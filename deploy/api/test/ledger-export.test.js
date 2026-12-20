import assert from 'node:assert/strict'
import { test } from 'node:test'
import { inflateRawSync } from 'node:zlib'
import Fastify from 'fastify'
import { PDFDocument } from 'pdf-lib'
import sharp from 'sharp'
import { HttpError } from '../src/errors.js'
import { exportPdf, exportZip } from '../src/ledger-export.js'
import ledgerExport from '../src/routes/ledger-export.js'
import { context, createVault } from '../src/vault.js'
import { buildZip } from '../src/zip.js'

/** the entries of a ZIP: name -> content (reads the central directory) */
function unzip (buf) {
  const out = new Map()
  const end = buf.lastIndexOf(Buffer.from([0x50, 0x4B, 0x05, 0x06]))
  const count = buf.readUInt16LE(end + 10)
  let p = buf.readUInt32LE(end + 16)
  for (let i = 0; i < count; i++) {
    const method = buf.readUInt16LE(p + 10)
    const size = buf.readUInt32LE(p + 20)
    const nameLen = buf.readUInt16LE(p + 28)
    const extra = buf.readUInt16LE(p + 30) + buf.readUInt16LE(p + 32)
    const offset = buf.readUInt32LE(p + 42)
    const name = buf.subarray(p + 46, p + 46 + nameLen).toString('utf8')
    const start = offset + 30 + buf.readUInt16LE(offset + 26) + buf.readUInt16LE(offset + 28)
    const body = buf.subarray(start, start + size)
    out.set(name, method === 8 ? inflateRawSync(body) : body)
    p += 46 + nameLen + extra
  }
  return out
}

async function samplePdf () {
  const doc = await PDFDocument.create()
  doc.addPage([300, 300])
  return Buffer.from(await doc.save())
}
const samplePng = () => sharp({ create: { width: 20, height: 20, channels: 3, background: '#cc6666' } }).png().toBuffer()

const rows = [
  { label: '2026-0001', date: '2026-07-25', text: 'Großeinkauf Lager: Brot, Käse & mehr', share: -6000, receipts: 2 },
  { label: '2026-0002', date: '2026-07-26', text: 'Zuschuss Stadt', share: 20_000, receipts: 0 },
]

test('the zip holds the receipts by number, the list as PDF and as CSV', async () => {
  const receipts = [
    { label: '2026-0001', name: 'rechnung.pdf', mime: 'application/pdf', bytes: await samplePdf() },
    { label: '2026-0001', name: 'foto.png', mime: 'image/png', bytes: await samplePng() },
  ]
  const zip = unzip(await exportZip({ organization: 'Stamm Silberfüchse', title: 'Belege: Sommerlager', period: '20.07.2026 – 01.08.2026', rows, receipts }))
  assert.deepEqual([...zip.keys()].toSorted(), ['Belege/2026-0001_1_rechnung.pdf', 'Belege/2026-0001_2_foto.png', 'Buchungsliste.csv', 'Buchungsliste.pdf'])
  assert.equal(zip.get('Buchungsliste.pdf').subarray(0, 5).toString(), '%PDF-')
  const csv = zip.get('Buchungsliste.csv').toString('utf8')
  assert.match(csv, /2026-0002;26\.07\.2026;"Zuschuss Stadt";200,00;0/)
  assert.match(csv, /2026-0001;25\.07\.2026;"Großeinkauf Lager: Brot, Käse & mehr";-60,00;2/)
  assert.deepEqual(zip.get('Belege/2026-0001_1_rechnung.pdf'), receipts[0].bytes)
})

test('the zip writer keeps umlauts in names and compresses', () => {
  const zip = unzip(buildZip([{ name: 'Übersicht/Käse.txt', data: Buffer.from('a'.repeat(1000)) }]))
  assert.equal(zip.get('Übersicht/Käse.txt').length, 1000)
})

test('the PDF has the cover first, then every receipt as pages', async () => {
  const receipts = [
    { label: '2026-0001', name: 'rechnung.pdf', mime: 'application/pdf', bytes: await samplePdf() },
    { label: '2026-0001', name: 'foto.png', mime: 'image/png', bytes: await samplePng() },
    { label: '2026-0001', name: 'kaputt.pdf', mime: 'application/pdf', bytes: Buffer.from('kein pdf') },
  ]
  const out = await PDFDocument.load(await exportPdf({ organization: 'Stamm', title: 'Belege: Sommerlager', period: '', rows, receipts }))
  assert.equal(out.getPageCount(), 1 + 3, 'cover + the PDF page + the image page + a note for the broken one')
})

test('a long list continues on a second cover page', async () => {
  const many = Array.from({ length: 120 }, (_, i) => ({ label: `2026-${String(i + 1).padStart(4, '0')}`, date: '2026-07-01', text: `Buchung ${i}`, share: -100, receipts: 1 }))
  const out = await PDFDocument.load(await exportPdf({ organization: 'Stamm', title: 'Viele', period: '', rows: many, receipts: [] }))
  assert.ok(out.getPageCount() >= 3)
})

test('the route builds the export from the rows the user may see, decrypts the receipts and logs it', async () => {
  const vault = createVault({ key: 'k' })
  const ORG = '11111111-1111-4111-8111-111111111111'
  const ACTION = '22222222-2222-4222-8222-222222222222'
  const E1 = '33333333-3333-4333-8333-333333333333'
  const R1 = '44444444-4444-4444-8444-444444444444'
  const pdf = await samplePdf()
  const stored = new Map([[`${ORG}/${E1}/${R1}`, vault.sealBytes(pdf, context(ORG, 'ledger', R1))]])
  let call = 0
  const logs = []
  const db = {
    asUser: async (_claims, fn) => fn(async () => {
      call++
      if (call === 1) {
        return [{ id: ACTION, name: 'Sommerlager', starts_on: '2026-07-20', ends_on: '2026-08-01', organization_id: ORG, organization: 'Stamm' }]
      }
      if (call === 2) {
        return [{ id: E1, year: 2026, receipt_no: 1, entry_date: '2026-07-25', text: 'Einkauf', direction: 'out', status: 'booked', share: '6000' }]
      }
      return [{ id: R1, entry_id: E1, name: 'rechnung.pdf', mime_type: 'application/pdf', storage_path: `${ORG}/${E1}/${R1}`, organization_id: ORG }]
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
    await app.register(ledgerExport, { db, vault, storageUrl: 'http://storage', serviceKey: 's' })
    const res = await app.inject({ method: 'GET', url: `/api/ledger/actions/${ACTION}/export?format=zip` })
    assert.equal(res.statusCode, 200, res.body)
    assert.equal(res.headers['content-type'], 'application/zip')
    assert.match(res.headers['content-disposition'], /Belege_Sommerlager\.zip/)
    assert.ok(unzip(res.rawPayload).has('Belege/2026-0001_1_rechnung.pdf'))
    assert.equal(logs[0][2], 'ledger.export')
    assert.equal((await app.inject({ method: 'GET', url: '/api/ledger/actions/nope/export' })).statusCode, 400)
  } finally {
    globalThis.fetch = realFetch
    await app.close()
  }
})
