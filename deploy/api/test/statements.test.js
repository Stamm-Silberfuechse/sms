import assert from 'node:assert/strict'
import { test } from 'node:test'
import Fastify from 'fastify'
import { HttpError } from '../src/errors.js'
import statements from '../src/routes/statements.js'
import { createVault } from '../src/vault.js'

const ORG = '11111111-1111-4111-8111-111111111111'
const ACCOUNT = '22222222-2222-4222-8222-222222222222'
const PDF = Buffer.from('%PDF-1.4\n1 0 obj\n<<>>\nendobj\n')
const QUERY = `org=${ORG}&account=${ACCOUNT}&from=2026-02-01&to=2026-02-28&closing=97500&name=Februar`

async function setup () {
  const stored = new Map()
  const rows = new Map()
  const logs = []
  const db = {
    asService: async fn => fn(async (strings, ...values) => {
      if (strings.join('?').includes('delete from public.ledger_statements')) {
        rows.delete(values[0])
      }
      return []
    }),
    asUser: async (_claims, fn) => fn(async (strings, ...values) => {
      const sql = strings.join('?')
      if (sql.includes('insert into public.ledger_statements')) {
        rows.set(values[0], { id: values[0], organization_id: ORG, name: values[6], mime_type: values[7], storage_path: values[9] })
        return []
      }
      if (sql.includes('delete from public.ledger_statements')) {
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
  app.setErrorHandler((error, _req, reply) => reply.code(error instanceof HttpError ? error.status : 500).send({ error: error.message }))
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
  await app.register(statements, { db, vault: createVault({ key: 'k' }), storageUrl: 'http://storage', serviceKey: 's' })
  return { app, stored, rows, logs, restore: () => {
    globalThis.fetch = realFetch
  } }
}

test('a statement is encrypted in storage, read back as it was, logged and deleted again', async () => {
  const { app, stored, rows, logs, restore } = await setup()
  try {
    const up = await app.inject({ method: 'POST', url: `/api/ledger/statements?${QUERY}`, headers: { 'content-type': 'application/pdf' }, payload: PDF })
    assert.equal(up.statusCode, 201, up.body)
    const { id } = up.json()
    const [[path, ciphertext]] = [...stored]
    assert.equal(path, `${ORG}/statements/${id}`)
    assert.ok(!ciphertext.includes('%PDF'), 'nothing readable in storage')
    const down = await app.inject({ method: 'GET', url: `/api/ledger/statements/${id}` })
    assert.deepEqual(down.rawPayload, PDF)
    assert.equal(down.headers['cache-control'], 'no-store')
    assert.deepEqual(logs.map(l => l[2]), ['ledger.statement.upload', 'ledger.statement.read'])
    assert.equal((await app.inject({ method: 'DELETE', url: `/api/ledger/statements/${id}` })).statusCode, 204)
    assert.equal(stored.size, 0)
    assert.equal(rows.size, 0)
  } finally {
    restore()
    await app.close()
  }
})

test('wrong uploads are refused: no period, wrong period, no PDF or image, too big, bad closing balance', async () => {
  const { app, stored, restore } = await setup()
  try {
    const post = (query, payload = PDF, type = 'application/pdf') => app.inject({ method: 'POST', url: `/api/ledger/statements?${query}`, headers: { 'content-type': type }, payload })
    assert.equal((await post(`org=${ORG}&account=${ACCOUNT}`)).statusCode, 400)
    assert.equal((await post(`org=${ORG}&account=${ACCOUNT}&from=2026-03-01&to=2026-02-01`)).statusCode, 400)
    assert.equal((await post(QUERY, Buffer.from('<script>1</script>'), 'application/octet-stream')).statusCode, 415)
    assert.equal((await post(QUERY, Buffer.concat([PDF, Buffer.alloc(10 * 1024 * 1024)]))).statusCode, 413)
    assert.equal((await post(`${QUERY}&closing=abc`)).statusCode, 400)
    assert.equal(stored.size, 0, 'nothing was stored')
  } finally {
    restore()
    await app.close()
  }
})
