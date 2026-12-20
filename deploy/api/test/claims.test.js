import assert from 'node:assert/strict'
import { test } from 'node:test'
import Fastify from 'fastify'
import { HttpError } from '../src/errors.js'
import claims, { ibanValid } from '../src/routes/claims.js'
import { createVault } from '../src/vault.js'

const ORG = '11111111-1111-4111-8111-111111111111'
const IBAN = 'DE89 3704 0044 0532 0130 00'

test('IBANs are checked by their checksum', () => {
  assert.equal(ibanValid(IBAN), true)
  assert.equal(ibanValid('de89370400440532013000'), true)
  assert.equal(ibanValid('DE89 3704 0044 0532 0130 01'), false)
  assert.equal(ibanValid('XX'), false)
  assert.equal(ibanValid(''), false)
})

async function setup ({ canWrite = true } = {}) {
  const rows = new Map()
  const logs = []
  const db = {
    asUser: async (_claims, fn) => fn(async (strings, ...values) => {
      const sql = strings.join('?')
      if (sql.includes('insert into public.ledger_claims')) {
        rows.set(values[0], { organization_id: ORG, title: values[2], bank_enc: values[8] })
        return []
      }
      if (sql.includes('select app.can')) {
        return [{ ok: canWrite }]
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
  await app.register(claims, { db, vault: createVault({ key: 'k' }) })
  return { app, rows, logs }
}

const body = (over = {}) => ({ org: ORG, title: 'Zeltheringe', amount_cents: 4500, expense_date: '2026-11-01', holder: 'Hanna Helfer', iban: IBAN, ...over })

test('the bank details are stored encrypted and only the treasury reads them back, logged', async () => {
  const { app, rows, logs } = await setup()
  const res = await app.inject({ method: 'POST', url: '/api/ledger/claims', payload: body() })
  assert.equal(res.statusCode, 201, res.body)
  const { id } = res.json()
  assert.ok(!rows.get(id).bank_enc.includes('DE89'), 'no IBAN in the row')
  assert.ok(!rows.get(id).bank_enc.includes('Hanna'), 'no holder in the row')
  const bank = await app.inject({ method: 'GET', url: `/api/ledger/claims/${id}/bank` })
  assert.equal(bank.statusCode, 200)
  assert.deepEqual(bank.json(), { holder: 'Hanna Helfer', iban: 'DE89370400440532013000' })
  assert.equal(logs[0][2], 'ledger.claim.bank')
  await app.close()
})

test('others than the treasury do not get the bank details', async () => {
  const { app } = await setup({ canWrite: false })
  const { id } = (await app.inject({ method: 'POST', url: '/api/ledger/claims', payload: body() })).json()
  const bank = await app.inject({ method: 'GET', url: `/api/ledger/claims/${id}/bank` })
  assert.equal(bank.statusCode, 403)
  await app.close()
})

test('incomplete or wrong claims are refused', async () => {
  const { app, rows } = await setup()
  for (const bad of [{ iban: 'DE00' }, { holder: '' }, { amount_cents: 0 }, { amount_cents: 1.5 }, { title: ' ' }, { expense_date: 'gestern' }, { category_id: 'x' }]) {
    const res = await app.inject({ method: 'POST', url: '/api/ledger/claims', payload: body(bad) })
    assert.equal(res.statusCode, 400, JSON.stringify(bad))
  }
  assert.equal(rows.size, 0)
  await app.close()
})
