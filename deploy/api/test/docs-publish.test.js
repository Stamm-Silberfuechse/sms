import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'
import Fastify from 'fastify'
import { currentBuild, KEEP_BUILDS, publishDocs } from '../src/docs-publish.js'
import { loadLegalTemplates } from '../src/legal.js'
import docsRoutes from '../src/routes/docs.js'

// #97: the handbook of the image plus the filled-in pages, as a new build that `current` switches to
function site () {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'site-'))
  fs.mkdirSync(path.join(dir, 'seite'))
  fs.writeFileSync(path.join(dir, 'index.html'), '<h1>Handbuch</h1>')
  fs.writeFileSync(path.join(dir, 'seite', 'index.html'), 'Seite')
  fs.writeFileSync(path.join(dir, 'impressum.html'), 'Vorlage')
  return dir
}

test('a publication is a complete new build, current switches, the newest three stay', async () => {
  const siteDir = site()
  const outDir = fs.mkdtempSync(path.join(os.tmpdir(), 'out-'))
  const t0 = Date.parse('2026-12-28T10:00:00Z')
  const stamps = []
  for (let i = 0; i < 5; i++) {
    stamps.push(await publishDocs({ siteDir, outDir, pages: { 'impressum.html': `Impressum ${i}` }, info: { version: `v${i}` }, now: new Date(t0 + i * 1000) }))
  }
  assert.equal(fs.readlinkSync(path.join(outDir, 'current')), `builds/${stamps[4]}`)
  assert.equal(fs.readFileSync(path.join(outDir, 'current', 'impressum.html'), 'utf8'), 'Impressum 4')
  assert.equal(fs.readFileSync(path.join(outDir, 'current', 'seite', 'index.html'), 'utf8'), 'Seite')
  assert.deepEqual(fs.readdirSync(path.join(outDir, 'builds')).toSorted(), stamps.slice(-KEEP_BUILDS))
  const current = await currentBuild(outDir)
  assert.equal(current.build, stamps[4])
  assert.equal(current.version, 'v4')
  assert.equal(current.published_at, '2026-12-28T10:00:04.000Z')
  // the same second: a second folder, not an overwrite
  const again = await publishDocs({ siteDir, outDir, pages: {}, now: new Date(t0 + 4000) })
  assert.equal(again, `${stamps[4]}-1`)
  // a page name cannot leave the build
  await publishDocs({ siteDir, outDir, pages: { '../../böse.html': 'x' } })
  assert.equal(fs.existsSync(path.join(outDir, 'böse.html')), false)
  assert.equal(await currentBuild(fs.mkdtempSync(path.join(os.tmpdir(), 'none-'))), null)
})

test('the routes: admins only, refused without setup, settings point at the published pages', async () => {
  const siteDir = site()
  const outDir = fs.mkdtempSync(path.join(os.tmpdir(), 'out-'))
  const queries = []
  const db = {
    // app.can(): only the claim "admin" may; the organization has no addresses yet
    asUser: async (claims, fn) => fn(async () => [{ ok: claims.sub === 'admin', admin: false }]),
    asService: async fn => fn(strings => {
      queries.push(strings.join('?'))
      return strings.join('').includes('count(*)') ? [{ settings: { legal: { holder: 'Stamm Muster' } }, organizations: 1 }] : []
    }),
    logEvent: async (...args) => queries.push(`log ${args[2]}`),
  }
  const ORG = '6d7f1a52-1c1b-4d8e-9a3e-2f0e4b7c9d10'
  const make = async docsUrl => {
    const app = Fastify()
    app.addHook('onRequest', async req => {
      req.claims = { sub: req.headers['x-who'] }
    })
    await app.register(docsRoutes, { db, publicUrl: 'https://sms.example.invalid', docsUrl, outDir, siteDir, legalTemplates: loadLegalTemplates() })
    return app
  }
  const app = await make('https://docs.example.invalid/')
  assert.equal((await app.inject({ method: 'POST', url: '/api/docs/publish', payload: { org: ORG }, headers: { 'x-who': 'someone' } })).statusCode, 403)
  const res = await app.inject({ method: 'POST', url: '/api/docs/publish', payload: { org: ORG }, headers: { 'x-who': 'admin' } })
  assert.equal(res.statusCode, 200, res.body)
  assert.equal(res.json().url, 'https://docs.example.invalid')
  const imprint = fs.readFileSync(path.join(outDir, 'current', 'impressum.html'), 'utf8')
  assert.match(imprint, /Stamm Muster/)
  assert.match(imprint, /docs\.example\.invalid/)
  assert.ok(res.json().placeholders > 0, 'the missing details are counted')
  assert.ok(queries.some(q => q.includes('jsonb_set')), 'empty addresses are filled in')
  assert.ok(queries.includes('log docs.publish'))
  const status = await app.inject({ url: `/api/docs/status?org=${ORG}`, headers: { 'x-who': 'admin' } })
  assert.equal(status.json().enabled, true)
  assert.equal(status.json().current.build, res.json().build)
  await app.close()

  const off = await make('')
  const refused = await off.inject({ method: 'POST', url: '/api/docs/publish', payload: { org: ORG }, headers: { 'x-who': 'admin' } })
  assert.equal(refused.statusCode, 409)
  assert.match(refused.body, /nicht zum Veröffentlichen eingerichtet/)
  await off.close()
})
