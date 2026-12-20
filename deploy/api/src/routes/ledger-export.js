// Receipt export of an action or trip (#314): everything booked for it, sorted by receipt number, with a cover (list of bookings and totals).
//   GET /api/ledger/actions/:id/export?format=pdf|zip      ledger.read; every export is logged
import { HttpError } from '../errors.js'
import { exportPdf, exportZip, receiptLabel } from '../ledger-export.js'
import { context } from '../vault.js'

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const MAX_BYTES = 200 * 1024 * 1024

export default async function ledgerExport (app, { db, vault, storageUrl, serviceKey }) {
  const headers = { authorization: `Bearer ${serviceKey}`, apikey: serviceKey }
  const objectUrl = path => `${storageUrl}/object/ledger/${path.split('/').map(part => encodeURIComponent(part)).join('/')}`

  app.get('/api/ledger/actions/:id/export', async (req, reply) => {
    if (!vault.configured) {
      throw new HttpError(503, 'Der Schlüssel für vertrauliche Daten fehlt auf dem Server (DATA_KEY).')
    }
    const { id } = req.params
    const format = req.query.format === 'zip' ? 'zip' : 'pdf'
    if (!UUID.test(id)) {
      throw new HttpError(400, 'Ungültige Anfrage.')
    }
    // everything as the user: no right, no rows
    const data = await db.asUser(req.claims, async tx => {
      const [action] = await tx`
        select a.id, a.name, a.starts_on, a.ends_on, a.organization_id, (select name from public.organizations o where o.id = a.organization_id) as organization
        from public.ledger_actions a where a.id = ${id}`
      if (!action) {
        return null
      }
      const entries = await tx`
        select e.id, e.year, e.receipt_no, e.entry_date, e.text, e.direction, e.status,
               sum(s.amount_cents) filter (where s.action_id = ${id})::bigint as share
        from public.ledger_entries e join public.ledger_splits s on s.entry_id = e.id and s.action_id = ${id}
        where e.status in ('booked', 'reversed')
        group by e.id order by e.year, e.receipt_no`
      const files = entries.length === 0
        ? []
        : await tx`select id, entry_id, name, mime_type, storage_path, organization_id from public.ledger_receipts
                   where entry_id = any(${entries.map(e => e.id)}::uuid[]) order by created_at`
      return { action, entries, files }
    })
    if (!data) {
      throw new HttpError(404, 'Diese Aktion gibt es nicht, oder du darfst sie nicht sehen.')
    }
    const { action, entries, files } = data
    const byEntry = Map.groupBy(files, f => f.entry_id)
    const rows = entries.map(e => ({
      label: receiptLabel(e), date: e.entry_date instanceof Date ? e.entry_date.toISOString() : String(e.entry_date), text: e.text,
      share: (e.direction === 'in' ? 1 : -1) * Number(e.share), receipts: byEntry.get(e.id)?.length ?? 0,
    }))
    const receipts = []
    let total = 0
    for (const e of entries) {
      for (const f of byEntry.get(e.id) ?? []) {
        const res = await fetch(objectUrl(f.storage_path), { headers })
        if (!res.ok) {
          throw new HttpError(502, `Der Beleg „${f.name}“ fehlt im Speicher.`)
        }
        let bytes
        try {
          bytes = vault.openBytes(Buffer.from(await res.arrayBuffer()), context(f.organization_id, 'ledger', f.id))
        } catch {
          throw new HttpError(500, `Der Beleg „${f.name}“ lässt sich nicht entschlüsseln.`)
        }
        total += bytes.length
        if (total > MAX_BYTES) {
          throw new HttpError(413, 'Die Belege sind zusammen zu groß für einen Export. Bitte nach Zeitraum aufteilen.')
        }
        receipts.push({ label: receiptLabel(e), name: f.name, mime: f.mime_type, bytes })
      }
    }
    const period = action.starts_on ? `${[action.starts_on, action.ends_on].filter(Boolean).map(d => String(d instanceof Date ? d.toISOString() : d).slice(0, 10).split('-').toReversed().join('.')).join(' – ')}` : ''
    const input = { organization: action.organization, title: `Belege: ${action.name}`, period, rows, receipts }
    const out = format === 'zip' ? await exportZip(input) : await exportPdf(input)
    await db.logEvent(action.organization_id, req.claims.sub, 'ledger.export', 'ledger', action.name, { format, bookings: rows.length, receipts: receipts.length }, { action_id: id })
    const name = `Belege_${action.name.replaceAll(/[^\p{L}\p{N}._-]+/gu, '_').slice(0, 60)}.${format}`
    return reply
      .header('content-type', format === 'zip' ? 'application/zip' : 'application/pdf')
      .header('content-disposition', `attachment; filename*=UTF-8''${encodeURIComponent(name)}`)
      .header('cache-control', 'no-store')
      .send(out)
  })
}
