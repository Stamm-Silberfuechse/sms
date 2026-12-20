import assert from 'node:assert/strict'
import { test } from 'node:test'
import Fastify from 'fastify'
import { HttpError } from '../src/errors.js'
import documents, { cleanName, sniff } from '../src/routes/documents.js'
import { createVault } from '../src/vault.js'

const ORG = '11111111-1111-4111-8111-111111111111'
const PERSON = '22222222-2222-4222-8222-222222222222'
const TAG = '33333333-3333-4333-8333-333333333333'
const PDF = Buffer.from('%PDF-1.4\n1 0 obj\n<<>>\nendobj\n')

test('what a file is comes from its bytes, not from what is claimed', () => {
  assert.equal(sniff(PDF).ext, 'pdf')
  assert.equal(sniff(Buffer.from([0xFF, 0xD8, 0xFF, 0xE0, 0, 0])).mime, 'image/jpeg')
  assert.equal(sniff(Buffer.from([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A, 0])).mime, 'image/png')
  assert.equal(sniff(Buffer.concat([Buffer.from('RIFF'), Buffer.alloc(4), Buffer.from('WEBP')])).mime, 'image/webp')
  assert.equal(sniff(Buffer.from('<html><script>alert(1)</script>')), null)
  assert.equal(sniff(Buffer.from('MZ\u0090\u0000')), null)
})

test('file names are safe to show and to put in a header', () => {
  assert.equal(cleanName('Zeugnis', 'pdf'), 'Zeugnis.pdf')
  assert.equal(cleanName('scan.PDF', 'pdf'), 'scan.PDF')
  assert.equal(cleanName('../../etc/passwd', 'pdf'), '.._.._etc_passwd.pdf')
  assert.equal(cleanName('a"b\r\nSet-Cookie: x', 'png'), 'a_b__Set-Cookie_ x.png')
  assert.equal(cleanName('', 'jpg'), 'Datei.jpg')
  assert.ok(cleanName('x'.repeat(500), 'pdf').length <= 154)
})

/** the route with a fake database and storage: whatever lands in "storage" is what a stolen disk would see */
async function setup ({ allowed = true } = {}) {
  const stored = new Map()
  const rows = new Map()
  const logs = []
  const db = {
    asService: async fn => fn(Object.assign(
      async (strings, ...values) => {
        const sql = strings.join('?')
        if (sql.includes('from public.persons')) {
          return [{ org: ORG, first_name: 'Kai', last_name: 'Test' }]
        }
        if (sql.includes('from public.file_tags')) {
          return [{ name: 'Führungszeugnis' }]
        }
        if (sql.includes('delete from public.person_files')) {
          rows.delete(values[0])
        }
        return []
      },
      {},
    )),
    asUser: async (_claims, fn) => fn(async (strings, ...values) => {
      const sql = strings.join('?')
      if (!allowed) {
        throw Object.assign(new Error('permission denied'), { code: '42501' })
      }
      if (sql.includes('insert into public.person_files')) {
        rows.set(values[0], { id: values[0], organization_id: ORG, person_id: PERSON, name: values[4], mime_type: values[5], storage_path: values[7], tag: 'Führungszeugnis', first_name: 'Kai', last_name: 'Test' })
        return []
      }
      if (sql.includes('delete from public.person_files')) {
        const row = rows.get(values[0])
        rows.delete(values[0])
        return row ? [row] : []
      }
      return rows.has(values[0]) ? [rows.get(values[0])] : []
    }),
    logEvent: async (...args) => logs.push(args),
  }
  const app = Fastify()
  app.addHook('onRequest', async req => {
    req.claims = { sub: 'login-1' }
  })
  app.setErrorHandler((error, _req, reply) => {
    if (error instanceof HttpError) {
      return reply.code(error.status).send({ error: error.message })
    }
    return reply.code(error.code === '42501' ? 403 : 500).send({ error: error.message })
  })
  const realFetch = globalThis.fetch
  globalThis.fetch = async (url, init = {}) => {
    const path = decodeURIComponent(new URL(url).pathname.replace('/object/documents/', ''))
    if (init.method === 'POST') {
      stored.set(path, Buffer.from(init.body))
      return new Response('{}')
    }
    if (init.method === 'DELETE') {
      stored.delete(path)
      return new Response('{}')
    }
    return stored.has(path) ? new Response(stored.get(path)) : new Response('', { status: 404 })
  }
  await app.register(documents, { db, vault: createVault({ key: 'k' }), storageUrl: 'http://storage', serviceKey: 's' })
  return { app, stored, rows, logs, restore: () => {
    globalThis.fetch = realFetch
  } }
}

test('an upload is encrypted in storage, read back as it was, logged, and deleted again', async () => {
  const { app, stored, rows, logs, restore } = await setup()
  try {
    const up = await app.inject({ method: 'POST', url: `/api/documents/persons/${PERSON}?tag=${TAG}&name=Zeugnis`, headers: { 'content-type': 'application/pdf' }, payload: PDF })
    assert.equal(up.statusCode, 201, up.body)
    const { id, name } = up.json()
    assert.equal(name, 'Zeugnis.pdf')
    const [[path, ciphertext]] = [...stored]
    assert.equal(path, `${ORG}/${PERSON}/${id}`)
    assert.ok(!ciphertext.includes('%PDF'), 'nothing readable in storage')

    const down = await app.inject({ method: 'GET', url: `/api/documents/${id}` })
    assert.equal(down.statusCode, 200)
    assert.deepEqual(down.rawPayload, PDF)
    assert.match(down.headers['content-disposition'], /^attachment; filename\*=UTF-8''Zeugnis\.pdf$/)
    assert.equal(down.headers['cache-control'], 'no-store')
    const shown = await app.inject({ method: 'GET', url: `/api/documents/${id}?inline=1` })
    assert.match(shown.headers['content-disposition'], /^inline/)

    assert.deepEqual(logs.map(l => l[2]), ['document.upload', 'document.read', 'document.read'], 'every access is logged')

    const gone = await app.inject({ method: 'DELETE', url: `/api/documents/${id}` })
    assert.equal(gone.statusCode, 204)
    assert.equal(stored.size, 0)
    assert.equal(rows.size, 0)
  } finally {
    restore()
    await app.close()
  }
})

test('wrong files are refused: not a pdf or image, too big, no tag', async () => {
  const { app, stored, restore } = await setup()
  try {
    const html = await app.inject({ method: 'POST', url: `/api/documents/persons/${PERSON}?tag=${TAG}`, headers: { 'content-type': 'application/octet-stream' }, payload: Buffer.from('<script>1</script>') })
    assert.equal(html.statusCode, 415)
    const big = await app.inject({ method: 'POST', url: `/api/documents/persons/${PERSON}?tag=${TAG}`, headers: { 'content-type': 'application/pdf' }, payload: Buffer.concat([PDF, Buffer.alloc(10 * 1024 * 1024)]) })
    assert.equal(big.statusCode, 413)
    const noTag = await app.inject({ method: 'POST', url: `/api/documents/persons/${PERSON}`, headers: { 'content-type': 'application/pdf' }, payload: PDF })
    assert.equal(noTag.statusCode, 400)
    assert.equal(stored.size, 0, 'nothing was stored')
  } finally {
    restore()
    await app.close()
  }
})

test('without the right, nothing is stored and nothing is read', async () => {
  const { app, stored, restore } = await setup({ allowed: false })
  try {
    const up = await app.inject({ method: 'POST', url: `/api/documents/persons/${PERSON}?tag=${TAG}`, headers: { 'content-type': 'application/pdf' }, payload: PDF })
    assert.equal(up.statusCode, 403)
    assert.equal(stored.size, 0)
    const down = await app.inject({ method: 'GET', url: `/api/documents/${TAG}` })
    assert.equal(down.statusCode, 403)
  } finally {
    restore()
    await app.close()
  }
})
