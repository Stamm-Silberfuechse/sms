// Receipts of the cash book (#304, #311): PDF or image files attached to bookings or to claims (reimbursement requests, until they are paid). Stored encrypted (vault.js) in the private bucket "ledger";
// the database holds the directory (public.ledger_receipts) and decides who may read (ledger.read) and write (ledger.write), as the user.
// Every read, upload and delete is logged. A receipt of a booked entry is kept (the database refuses deleting it).
//   POST   /api/ledger/entries/:id/receipts?name=<file name>   the file as the request body (pdf, jpeg, png, webp; 10 MB)
//   POST   /api/ledger/claims/:id/receipts?name=<file name>    the same for a claim (the claimant, while it is submitted)
//   GET    /api/ledger/receipts/:id                            the decrypted file (?inline=1 to show it in the browser)
//   DELETE /api/ledger/receipts/:id                            only while the booking is a draft
import { randomUUID } from 'node:crypto'
import { HttpError } from '../errors.js'
import { context } from '../vault.js'
import { cleanName, MAX_FILE, sniff } from './documents.js'

export const MAX_PER_ENTRY = 20
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export default async function receipts (app, { db, vault, storageUrl, serviceKey }) {
  const headers = { authorization: `Bearer ${serviceKey}`, apikey: serviceKey }
  const objectUrl = path => `${storageUrl}/object/ledger/${path.split('/').map(part => encodeURIComponent(part)).join('/')}`

  app.addContentTypeParser(
    ['application/pdf', 'image/jpeg', 'image/png', 'image/webp', 'application/octet-stream'],
    { parseAs: 'buffer', bodyLimit: MAX_FILE + 1024 },
    (_req, body, done) => done(null, body),
  )

  function needVault () {
    if (!vault.configured) {
      throw new HttpError(503, 'Der Schlüssel für vertrauliche Daten fehlt auf dem Server (DATA_KEY).')
    }
  }

  /** checks the file, writes the row as the user (row-level security decides) and then the encrypted file; owner: { entry } or { claim } */
  async function upload (req, reply, owner) {
    needVault()
    const { id: ownerId } = req.params
    const bytes = req.body
    if (!UUID.test(ownerId) || !Buffer.isBuffer(bytes) || bytes.length === 0) {
      throw new HttpError(400, 'Ungültige Anfrage.')
    }
    if (bytes.length > MAX_FILE) {
      throw new HttpError(413, 'Die Datei ist größer als 10 MB.')
    }
    const kind = sniff(bytes)
    if (!kind) {
      throw new HttpError(415, 'Erlaubt sind PDF-Dateien und Bilder (JPEG, PNG, WebP).')
    }
    const [e] = owner === 'claim'
      ? await db.asService(tx => tx`
        select organization_id as org, title as text, status, (select count(*)::int from public.ledger_receipts r where r.claim_id = c.id) as count
        from public.ledger_claims c where c.id = ${ownerId}`)
      : await db.asService(tx => tx`
        select organization_id as org, text, 'draft' as status, (select count(*)::int from public.ledger_receipts r where r.entry_id = e.id) as count
        from public.ledger_entries e where e.id = ${ownerId}`)
    if (!e) {
      throw new HttpError(404, owner === 'claim' ? 'Diese Auslage gibt es nicht.' : 'Diese Buchung gibt es nicht.')
    }
    if (owner === 'claim' && e.status !== 'submitted') {
      throw new HttpError(409, 'Zu dieser Auslage lassen sich keine Belege mehr hinzufügen.')
    }
    if (e.count >= MAX_PER_ENTRY) {
      throw new HttpError(409, `Pro Buchung sind höchstens ${MAX_PER_ENTRY} Belege möglich.`)
    }
    const id = randomUUID()
    const path = `${e.org}/${ownerId}/${id}`
    const fileName = cleanName(req.query.name, kind.ext)
    // the row first, as the user: row-level security decides (ledger.write, or the claimant of the claim); the file follows
    await (owner === 'claim'
      ? db.asUser(req.claims, tx => tx`
        insert into public.ledger_receipts (id, organization_id, claim_id, name, mime_type, size, storage_path, created_by)
        values (${id}, ${e.org}, ${ownerId}, ${fileName}, ${kind.mime}, ${bytes.length}, ${path}, ${req.claims.sub})`)
      : db.asUser(req.claims, tx => tx`
        insert into public.ledger_receipts (id, organization_id, entry_id, name, mime_type, size, storage_path, created_by)
        values (${id}, ${e.org}, ${ownerId}, ${fileName}, ${kind.mime}, ${bytes.length}, ${path}, ${req.claims.sub})`))
    try {
      const res = await fetch(objectUrl(path), {
        method: 'POST', headers: { ...headers, 'content-type': 'application/octet-stream' },
        body: vault.sealBytes(bytes, context(e.org, 'ledger', id)),
      })
      if (!res.ok) {
        throw new Error(`storage ${res.status}`)
      }
    } catch (error) {
      await db.asService(tx => tx`delete from public.ledger_receipts where id = ${id}`)
      req.log.error({ err: String(error) }, 'receipt upload failed')
      throw new HttpError(502, 'Der Beleg konnte nicht gespeichert werden. Bitte versuch es noch einmal.')
    }
    await db.logEvent(e.org, req.claims.sub, 'ledger.receipt.upload', 'ledger', `${fileName}: ${e.text}`, { size: bytes.length },
      owner === 'claim' ? { claim_id: ownerId, receipt_id: id } : { entry_id: ownerId, receipt_id: id })
    return reply.code(201).send({ id, name: fileName, mime_type: kind.mime, size: bytes.length })
  }

  app.post('/api/ledger/entries/:id/receipts', (req, reply) => upload(req, reply, 'entry'))
  app.post('/api/ledger/claims/:id/receipts', (req, reply) => upload(req, reply, 'claim'))

  app.get('/api/ledger/receipts/:id', async (req, reply) => {
    needVault()
    const { id } = req.params
    if (!UUID.test(id)) {
      throw new HttpError(400, 'Ungültige Anfrage.')
    }
    // as the user: no row, no file
    const [file] = await db.asUser(req.claims, tx => tx`
      select r.id, r.organization_id, r.entry_id, r.claim_id, r.name, r.mime_type, r.storage_path from public.ledger_receipts r where r.id = ${id}`)
    if (!file) {
      throw new HttpError(404, 'Diesen Beleg gibt es nicht, oder du darfst ihn nicht sehen.')
    }
    const res = await fetch(objectUrl(file.storage_path), { headers })
    if (!res.ok) {
      throw new HttpError(404, 'Der Beleg fehlt im Speicher.')
    }
    let bytes
    try {
      bytes = vault.openBytes(Buffer.from(await res.arrayBuffer()), context(file.organization_id, 'ledger', file.id))
    } catch (error) {
      req.log.error({ err: String(error), file: id }, 'receipt cannot be decrypted (DATA_KEY changed?)')
      throw new HttpError(500, 'Der Beleg lässt sich nicht entschlüsseln.')
    }
    await db.logEvent(file.organization_id, req.claims.sub, 'ledger.receipt.read', 'ledger', file.name, {}, { entry_id: file.entry_id, claim_id: file.claim_id, receipt_id: file.id })
    const inline = req.query.inline === '1' && ['application/pdf', 'image/jpeg', 'image/png', 'image/webp'].includes(file.mime_type)
    return reply
      .header('content-type', file.mime_type)
      .header('content-disposition', `${inline ? 'inline' : 'attachment'}; filename*=UTF-8''${encodeURIComponent(file.name)}`)
      .header('cache-control', 'no-store')
      .header('x-content-type-options', 'nosniff')
      .send(bytes)
  })

  app.delete('/api/ledger/receipts/:id', async (req, reply) => {
    const { id } = req.params
    if (!UUID.test(id)) {
      throw new HttpError(400, 'Ungültige Anfrage.')
    }
    // as the user; the database refuses it for a booked entry
    const [gone] = await db.asUser(req.claims, tx => tx`
      delete from public.ledger_receipts r where r.id = ${id} returning r.organization_id, r.entry_id, r.claim_id, r.storage_path, r.name`)
    if (!gone) {
      throw new HttpError(404, 'Diesen Beleg gibt es nicht, oder du darfst ihn nicht löschen.')
    }
    const res = await fetch(objectUrl(gone.storage_path), { method: 'DELETE', headers })
    if (!res.ok && res.status !== 404) {
      // the row is gone; the leftover is an orphan and goes with the next cleanup
      req.log.warn({ status: res.status, path: gone.storage_path }, 'receipt object not deleted')
    }
    await db.logEvent(gone.organization_id, req.claims.sub, 'ledger.receipt.delete', 'ledger', gone.name, {}, { entry_id: gone.entry_id, claim_id: gone.claim_id, receipt_id: id })
    return reply.code(204).send()
  })
}
