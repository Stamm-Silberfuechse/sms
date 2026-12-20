import assert from 'node:assert/strict'
import { test } from 'node:test'
import Fastify from 'fastify'
import storageRoutes from '../src/routes/storage.js'

/** an app whose database knows two rights: org.admin and the platform right */
async function setup ({ orgAdmin, platform }) {
  const tx = (strings, ...values) => {
    const text = strings.join('?')
    if (/app\.can/.test(text)) {
      return Promise.resolve([{ ok: orgAdmin && values[1] === 'org.admin' }])
    }
    if (/is_platform_admin/.test(text)) {
      return Promise.resolve([{ admin: platform }])
    }
    return Promise.resolve([])
  }
  const target = { status: async () => ({ mode: 'gateway' }), test: async () => ({ ok: true }), startMove: async () => {}, switchOver: async () => ({}), cancel: async () => {} }
  const db = { asUser: (claims, fn) => fn(tx), logEvent: async () => {} }
  const app = Fastify()
  app.addHook('onRequest', async req => {
    req.claims = { sub: 'caller' }
  })
  await app.register(storageRoutes, { db, target, enabled: true })
  return app
}

const ORG = '11111111-1111-4111-8111-111111111111'

test('the storage target is for platform administrators: an org.admin alone gets 403 on every route (#243)', async () => {
  const app = await setup({ orgAdmin: true, platform: false })
  assert.equal((await app.inject({ method: 'GET', url: `/api/admin/storage/target?org=${ORG}` })).statusCode, 403)
  for (const path of ['test', 'move', 'switch', 'cancel']) {
    const res = await app.inject({ method: 'POST', url: `/api/admin/storage/target/${path}`, payload: { org: ORG, target: { kind: 'local' } } })
    assert.equal(res.statusCode, 403, path)
  }
})

test('a platform administrator may use it, someone without org.admin may not', async () => {
  const ok = await setup({ orgAdmin: true, platform: true })
  assert.equal((await ok.inject({ method: 'GET', url: `/api/admin/storage/target?org=${ORG}` })).statusCode, 200)
  const nobody = await setup({ orgAdmin: false, platform: true })
  assert.equal((await nobody.inject({ method: 'GET', url: `/api/admin/storage/target?org=${ORG}` })).statusCode, 403)
})
