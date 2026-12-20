import assert from 'node:assert/strict'
import { test } from 'node:test'
import Fastify from 'fastify'
import { HttpError } from '../src/errors.js'
import receipts from '../src/routes/receipts.js'
import { createVault } from '../src/vault.js'

const ORG = '11111111-1111-4111-8111-111111111111'
const ENTRY = '22222222-2222-4222-8222-222222222222'
const PDF = Buffer.from('%PDF-1.4\n1 0 obj\n<<>>\nendobj\n')

/** the route with a fake database and storage: whatever lands in "storage" is what a stolen disk would see */
async function setup ({ allowed = true, existing = 0 } = {}) {
  const stored = new Map()
  const rows = new Map()
  const logs = []
  const db = {
    asService: async fn => fn(async (strings, ...values) => {
      const sql = strings.join('?')
      if (sql.includes('from public.ledger_entries')) {
        return [{ org: ORG, text: 'Material', count: existing }]
      }
      if (sql.includes('delete from public.ledger_receipts')) {
        rows.delete(values[0])
      }
      return []
    }),
    asUser: async (_claims, fn) => fn(async (strings, ...values) => {
      const sql = strings.join('?')
      if (!allowed) {
        throw Object.assign(new Error('permission denied'), { code: '42501' })
      }
      if (sql.includes('insert into public.ledger_receipts')) {
        rows.set(values[0], { id: values[0], organization_id: ORG, entry_id: ENTRY, name: values[3], mime_type: values[4], storage_path: values[6] })
        return []
      }
      if (sql.includes('delete from public.ledger_receipts')) {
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
    const path = decodeURIComponent(new URL(url).pathname.replace('/object/ledger/', ''))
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
  await app.register(receipts, { db, vault: createVault({ key: 'k' }), storageUrl: 'http://storage', serviceKey: 's' })
  return { app, stored, rows, logs, restore: () => {
    globalThis.fetch = realFetch
  } }
}

test('a receipt is encrypted in storage, read back as it was, logged, and deleted again', async () => {
  const { app, stored, rows, logs, restore } = await setup()
  try {
    const up = await app.inject({ method: 'POST', url: `/api/ledger/entries/${ENTRY}/receipts?name=Rechnung`, headers: { 'content-type': 'application/pdf' }, payload: PDF })
    assert.equal(up.statusCode, 201, up.body)
    const { id, name } = up.json()
    assert.equal(name, 'Rechnung.pdf')
    const [[path, ciphertext]] = [...stored]
    assert.equal(path, `${ORG}/${ENTRY}/${id}`)
    assert.ok(!ciphertext.includes('%PDF'), 'nothing readable in storage')

    const down = await app.inject({ method: 'GET', url: `/api/ledger/receipts/${id}` })
    assert.equal(down.statusCode, 200)
    assert.deepEqual(down.rawPayload, PDF)
    assert.match(down.headers['content-disposition'], /^attachment; filename\*=UTF-8''Rechnung\.pdf$/)
    assert.equal(down.headers['cache-control'], 'no-store')

    assert.deepEqual(logs.map(l => l[2]), ['ledger.receipt.upload', 'ledger.receipt.read'], 'every access is logged')

    const gone = await app.inject({ method: 'DELETE', url: `/api/ledger/receipts/${id}` })
    assert.equal(gone.statusCode, 204)
    assert.equal(stored.size, 0)
    assert.equal(rows.size, 0)
  } finally {
    restore()
    await app.close()
  }
})

test('wrong files are refused: not a pdf or image, too big, too many', async () => {
  const { app, stored, restore } = await setup()
  try {
    const html = await app.inject({ method: 'POST', url: `/api/ledger/entries/${ENTRY}/receipts`, headers: { 'content-type': 'application/octet-stream' }, payload: Buffer.from('<script>1</script>') })
    assert.equal(html.statusCode, 415)
    const big = await app.inject({ method: 'POST', url: `/api/ledger/entries/${ENTRY}/receipts`, headers: { 'content-type': 'application/pdf' }, payload: Buffer.concat([PDF, Buffer.alloc(10 * 1024 * 1024)]) })
    assert.equal(big.statusCode, 413)
    const bad = await app.inject({ method: 'POST', url: '/api/ledger/entries/nope/receipts', headers: { 'content-type': 'application/pdf' }, payload: PDF })
    assert.equal(bad.statusCode, 400)
    assert.equal(stored.size, 0, 'nothing was stored')
  } finally {
    restore()
    await app.close()
  }

  const full = await setup({ existing: 20 })
  try {
    const res = await full.app.inject({ method: 'POST', url: `/api/ledger/entries/${ENTRY}/receipts`, headers: { 'content-type': 'application/pdf' }, payload: PDF })
    assert.equal(res.statusCode, 409)
  } finally {
    full.restore()
    await full.app.close()
  }
})

test('without the right nothing is stored', async () => {
  const { app, stored, restore } = await setup({ allowed: false })
  try {
    const res = await app.inject({ method: 'POST', url: `/api/ledger/entries/${ENTRY}/receipts`, headers: { 'content-type': 'application/pdf' }, payload: PDF })
    assert.equal(res.statusCode, 403)
    assert.equal(stored.size, 0)
    const read = await app.inject({ method: 'GET', url: `/api/ledger/receipts/${ENTRY}` })
    assert.equal(read.statusCode, 403)
  } finally {
    restore()
    await app.close()
  }
})
