import assert from 'node:assert/strict'
import { test } from 'node:test'
import { inflateRawSync } from 'node:zlib'
import Fastify from 'fastify'
import { PDFDocument } from 'pdf-lib'
import { HttpError } from '../src/errors.js'
import { reportPdf } from '../src/report-pdf.js'
import ledgerReport from '../src/routes/ledger-report.js'
import { context, createVault } from '../src/vault.js'

const ORG = '11111111-1111-4111-8111-111111111111'
const E1 = '33333333-3333-4333-8333-333333333333'
const R1 = '44444444-4444-4444-8444-444444444444'
const S1 = '55555555-5555-4555-8555-555555555555'

function report (over = {}) {
  return {
    year: 2026, organization: 'Stamm Silberfüchse', generated_at: '2026-12-31T10:00:00Z', closed: true,
    summary: { start_cents: 98_000, opened_cents: 5000, income_cents: 20_000, expense_cents: 6000, end_cents: 117_000, prev_income_cents: 1000, prev_expense_cents: 2000, prev_end_cents: 98_000 },
    accounts: [{ id: 'a', name: 'Giro', kind: 'bank', start_cents: 98_000, opened_cents: 0, income_cents: 20_000, expense_cents: 6000, transfer_cents: -3000, end_cents: 109_000 }, { id: 'b', name: 'Barkasse', kind: 'bar', start_cents: 0, opened_cents: 5000, income_cents: 0, expense_cents: 0, transfer_cents: 3000, end_cents: 8000 }],
    months: Array.from({ length: 12 }, (_, i) => ({ month: i + 1, balance_cents: 98_000 + i * 1500 })),
    actions: [{ id: 'x', name: 'Sommerlager 2026', starts_on: '2026-07-20', ends_on: '2026-08-01', budget_cents: 100_000, participants: 24, km: 410, km_rate_cents: 30, income_cents: 20_000, expense_cents: 6000 }],
    categories: [{ id: 'c1', name: 'Material und Ausrüstung für alle Stufen', income_cents: 0, expense_cents: 6000, prev_income_cents: 0, prev_expense_cents: 2000 }, { id: 'c2', name: 'Zuschüsse', income_cents: 20_000, expense_cents: 0, prev_income_cents: 0, prev_expense_cents: 0 }],
    groups: [{ id: 'g', name: 'Pfadis', income_cents: 0, expense_cents: 6000, prev_income_cents: 0, prev_expense_cents: 2500 }, { id: null, name: null, income_cents: 20_000, expense_cents: 0, prev_income_cents: 0, prev_expense_cents: 0 }],
    budget: [{ id: 'b1', category: 'Material und Ausrüstung für alle Stufen', direction: 'out', grp: null, planned_cents: 5000, actual_cents: 6000 }],
    cash_counts: [{ date: '2026-06-30', account: 'Barkasse', target_cents: 8000, actual_cents: 7950, difference_cents: -50, signed_by: 'Karl Kassenwart', note: '' }],
    open: { drafts: 1, pending: 0, no_receipt: 1, statements_unreviewed: 0 },
    entries: [
      { id: E1, year: 2026, receipt_no: 1, entry_date: '2026-03-01', status: 'booked', kind: 'entry', direction: 'out', amount_cents: 6000, text: 'Zelt', account: 'Giro', assignment: 'Material · Sommerlager 2026', receipts: ['rechnung.pdf'] },
      { id: 'e2', year: 2026, receipt_no: 2, entry_date: '2026-03-05', status: 'booked', kind: 'entry', direction: 'in', amount_cents: 20_000, text: 'Zuschuss Stadt', account: 'Giro', assignment: 'Zuschüsse', receipts: [] },
    ],
    ...over,
  }
}

test('the report is a PDF with the cover sections, the list and the signature page', async () => {
  const doc = await PDFDocument.load(await reportPdf(report()))
  assert.ok(doc.getPageCount() >= 4, `${doc.getPageCount()} pages`)
})

test('an empty year and a long list still work', async () => {
  const empty = await PDFDocument.load(await reportPdf(report({ accounts: [], actions: [], categories: [], groups: [], budget: [], cash_counts: [], entries: [] })))
  assert.ok(empty.getPageCount() >= 3)
  const many = Array.from({ length: 150 }, (_, i) => ({ id: `e${i}`, year: 2026, receipt_no: i + 1, entry_date: '2026-05-01', status: 'booked', kind: 'entry', direction: 'out', amount_cents: 100, text: `Buchung ${i}`, account: 'Giro', assignment: 'Material', receipts: [] }))
  const long = await PDFDocument.load(await reportPdf(report({ entries: many })))
  assert.ok(long.getPageCount() > 5)
})

function unzipNames (buf) {
  const names = []
  const end = buf.lastIndexOf(Buffer.from([0x50, 0x4B, 0x05, 0x06]))
  let p = buf.readUInt32LE(end + 16)
  for (let i = 0; i < buf.readUInt16LE(end + 10); i++) {
    const len = buf.readUInt16LE(p + 28)
    names.push(buf.subarray(p + 46, p + 46 + len).toString('utf8'))
    p += 46 + len + buf.readUInt16LE(p + 30) + buf.readUInt16LE(p + 32)
  }
  return { names, inflate: inflateRawSync }
}

test('the route draws the report from the database document and builds the archive with decrypted files', async () => {
  const vault = createVault({ key: 'k' })
  const doc = await PDFDocument.create()
  doc.addPage([200, 200])
  const pdf = Buffer.from(await doc.save())
  const stored = new Map([
    [`${ORG}/${E1}/${R1}`, vault.sealBytes(pdf, context(ORG, 'ledger', R1))],
    [`${ORG}/statements/${S1}`, vault.sealBytes(pdf, context(ORG, 'ledger-statement', S1))],
  ])
  const logs = []
  let call = 0
  const db = {
    asUser: async (_claims, fn) => fn(async () => {
      call++
      if (call === 1) {
        return [{ report: report() }]
      }
      if (call === 2) {
        return [{ id: R1, entry_id: E1, name: 'rechnung.pdf', storage_path: `${ORG}/${E1}/${R1}`, organization_id: ORG }]
      }
      return [{ id: S1, name: 'auszug.pdf', storage_path: `${ORG}/statements/${S1}`, organization_id: ORG, period_from: '2026-02-01', period_to: '2026-02-28', account: 'Giro' }]
    }),
    logEvent: async (...args) => logs.push(args),
  }
  const app = Fastify()
  app.addHook('onRequest', async req => {
    req.claims = { sub: 'login-1' }
  })
  app.setErrorHandler((error, _req, reply) => reply.code(error instanceof HttpError ? error.status : 500).send({ error: error.message }))
  const realFetch = globalThis.fetch
  globalThis.fetch = async url => {
    const path = decodeURIComponent(new URL(url).pathname.replace('/object/ledger/', ''))
    return stored.has(path) ? new Response(stored.get(path)) : new Response('', { status: 404 })
  }
  try {
    await app.register(ledgerReport, { db, vault, storageUrl: 'http://storage', serviceKey: 's' })
    const one = await app.inject({ method: 'GET', url: `/api/ledger/report?org=${ORG}&year=2026&format=pdf` })
    assert.equal(one.statusCode, 200, one.body)
    assert.equal(one.rawPayload.subarray(0, 5).toString(), '%PDF-')
    assert.match(one.headers['content-disposition'], /Kassenbericht_2026\.pdf/)
    call = 0
    const zip = await app.inject({ method: 'GET', url: `/api/ledger/report?org=${ORG}&year=2026&format=zip` })
    assert.equal(zip.statusCode, 200, zip.body)
    assert.deepEqual(unzipNames(zip.rawPayload).names.toSorted(), ['Belege/2026-0001_1_rechnung.pdf', 'Buchungsliste_2026.csv', 'Kassenbericht_2026.pdf', 'Kontoauszuege/Giro_2026-02-01_2026-02-28.pdf', 'LIESMICH.txt'])
    assert.deepEqual(logs.map(l => l[2]), ['ledger.report', 'ledger.archive'])
    assert.equal((await app.inject({ method: 'GET', url: '/api/ledger/report?org=x&year=2026' })).statusCode, 400)
    assert.equal((await app.inject({ method: 'GET', url: `/api/ledger/report?org=${ORG}&year=1999` })).statusCode, 400)
  } finally {
    globalThis.fetch = realFetch
    await app.close()
  }
})
