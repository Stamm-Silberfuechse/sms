// The annual cash report of the cash book (#315). The numbers come from the database (ledger_report, as the user: ledger.read); this route draws the PDF and
// builds the archive of a year (report, list of bookings, receipts, statements) with the files decrypted.
//   GET /api/ledger/report?org=&year=&format=pdf|zip      pdf: the report; zip: the archive for the ten-year retention. Every call is logged.
import { HttpError } from '../errors.js'
import { day, receiptLabel } from '../ledger-export.js'
import { reportPdf } from '../report-pdf.js'
import { context } from '../vault.js'
import { buildZip } from '../zip.js'

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const MAX_BYTES = 300 * 1024 * 1024
const fileSafe = text => String(text).replaceAll(/[^\p{L}\p{N}._ -]+/gu, '_').trim().slice(0, 80) || 'Datei'

export default async function ledgerReport (app, { db, vault, storageUrl, serviceKey }) {
  const headers = { authorization: `Bearer ${serviceKey}`, apikey: serviceKey }
  const objectUrl = path => `${storageUrl}/object/ledger/${path.split('/').map(part => encodeURIComponent(part)).join('/')}`

  async function open (file, ctx) {
    const res = await fetch(objectUrl(file.storage_path), { headers })
    if (!res.ok) {
      throw new HttpError(502, `Die Datei „${file.name}“ fehlt im Speicher.`)
    }
    try {
      return vault.openBytes(Buffer.from(await res.arrayBuffer()), ctx)
    } catch {
      throw new HttpError(500, `Die Datei „${file.name}“ lässt sich nicht entschlüsseln.`)
    }
  }

  app.get('/api/ledger/report', async (req, reply) => {
    if (!vault.configured) {
      throw new HttpError(503, 'Der Schlüssel für vertrauliche Daten fehlt auf dem Server (DATA_KEY).')
    }
    const { org } = req.query
    const year = Number(req.query.year)
    const format = req.query.format === 'zip' ? 'zip' : 'pdf'
    if (!UUID.test(org ?? '') || !Number.isInteger(year) || year < 2000 || year > 2100) {
      throw new HttpError(400, 'Ungültige Anfrage.')
    }
    // as the user: no right, no report
    const { report, files, statements } = await db.asUser(req.claims, async tx => {
      const [{ report }] = await tx`select public.ledger_report(${org}::uuid, ${year}::integer) as report`
      if (format === 'pdf') {
        return { report, files: [], statements: [] }
      }
      const ids = report.entries.map(e => e.id)
      return {
        report,
        files: ids.length === 0 ? [] : await tx`select id, entry_id, name, storage_path, organization_id from public.ledger_receipts where entry_id = any(${ids}::uuid[]) order by created_at`,
        statements: await tx`
          select s.id, s.name, s.storage_path, s.organization_id, s.period_from, s.period_to, a.name as account
          from public.ledger_statements s join public.ledger_accounts a on a.id = s.account_id
          where s.organization_id = ${org} and extract(year from s.period_to) = ${year} order by s.period_to`,
      }
    }).catch(error => {
      if (error?.code === '42501') {
        throw new HttpError(403, 'Dafür fehlt dir die Berechtigung.')
      }
      throw error
    })
    const pdf = await reportPdf(report)
    let out = pdf
    if (format === 'zip') {
      const entryById = new Map(report.entries.map(e => [e.id, e]))
      const archive = [{ name: `Kassenbericht_${year}.pdf`, data: pdf }]
      const rows = report.entries.map(e => [
        e.receipt_no ? receiptLabel(e) : '', day(e.entry_date), e.account, `"${String(e.text).replaceAll('"', '""')}"`, `"${String(e.assignment ?? '').replaceAll('"', '""')}"`,
        e.direction === 'in' ? (Number(e.amount_cents) / 100).toFixed(2).replace('.', ',') : '', e.direction === 'out' ? (Number(e.amount_cents) / 100).toFixed(2).replace('.', ',') : '', e.receipts.length,
      ].join(';'))
      archive.push({ name: `Buchungsliste_${year}.csv`, data: Buffer.concat([Buffer.from([0xEF, 0xBB, 0xBF]), Buffer.from(`${['Beleg-Nr.', 'Datum', 'Konto', 'Text', 'Zuordnung', 'Einnahme', 'Ausgabe', 'Belege'].join(';')}\r\n${rows.join('\r\n')}\r\n`, 'utf8')]) })
      let total = 0
      const counter = new Map()
      for (const f of files) {
        const e = entryById.get(f.entry_id)
        const label = e?.receipt_no ? receiptLabel(e) : 'ohne-Nr'
        const k = (counter.get(label) ?? 0) + 1
        counter.set(label, k)
        const bytes = await open(f, context(f.organization_id, 'ledger', f.id))
        total += bytes.length
        if (total > MAX_BYTES) {
          throw new HttpError(413, 'Die Belege sind zusammen zu groß für ein Archiv.')
        }
        const ext = f.name.includes('.') ? f.name.slice(f.name.lastIndexOf('.')) : ''
        archive.push({ name: `Belege/${label}_${k}_${fileSafe(f.name.replace(/\.[^.]+$/, ''))}${ext}`, data: bytes })
      }
      for (const s of statements) {
        const bytes = await open(s, context(s.organization_id, 'ledger-statement', s.id))
        total += bytes.length
        if (total > MAX_BYTES) {
          throw new HttpError(413, 'Die Dateien sind zusammen zu groß für ein Archiv.')
        }
        const ext = s.name.includes('.') ? s.name.slice(s.name.lastIndexOf('.')) : ''
        archive.push({ name: `Kontoauszuege/${fileSafe(s.account)}_${String(s.period_from).slice(0, 10)}_${String(s.period_to).slice(0, 10)}${ext}`, data: bytes })
      }
      archive.push({
        name: 'LIESMICH.txt',
        data: Buffer.from(`Archiv der Kasse ${report.organization} für ${year}\r\n\r\nKassenbericht_${year}.pdf: der Bericht mit Unterschriftenfeldern\r\nBuchungsliste_${year}.csv: alle Buchungen des Jahres\r\nBelege/: alle Belege, benannt nach der Beleg-Nr.\r\nKontoauszuege/: die abgelegten Kontoauszüge\r\n\r\nAufbewahren bis zum 31.12.${year + 10} (zehn Jahre).\r\n`, 'utf8'),
      })
      out = buildZip(archive)
    }
    await db.logEvent(org, req.claims.sub, format === 'zip' ? 'ledger.archive' : 'ledger.report', 'ledger', `Kassenbericht ${year}`, { format, entries: report.entries.length })
    const name = format === 'zip' ? `Kassenarchiv_${year}.zip` : `Kassenbericht_${year}.pdf`
    return reply
      .header('content-type', format === 'zip' ? 'application/zip' : 'application/pdf')
      .header('content-disposition', `attachment; filename*=UTF-8''${encodeURIComponent(name)}`)
      .header('cache-control', 'no-store')
      .send(out)
  })
}
