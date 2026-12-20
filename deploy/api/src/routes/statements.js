// Account statements of the cash book (#313): PDF or image files per account and period, stored encrypted (vault.js) in the private bucket "ledger".
// The database holds the directory (public.ledger_statements) and decides as the user (ledger.read to look, ledger.write to add); every read, upload
// and delete is logged. A statement that is marked as reviewed is kept (the database refuses deleting it).
//   POST   /api/ledger/statements?org=&account=&from=&to=&closing=<cents>&name=   the file as the request body (pdf, jpeg, png, webp; 10 MB)
//   GET    /api/ledger/statements/:id                                              the decrypted file (?inline=1 to show it in the browser)
//   DELETE /api/ledger/statements/:id                                              only while it is not reviewed
import { randomUUID } from 'node:crypto'
import { HttpError } from '../errors.js'
import { context } from '../vault.js'
import { cleanName, MAX_FILE, sniff } from './documents.js'

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const DAY = /^\d{4}-\d{2}-\d{2}$/

export default async function statements (app, { db, vault, storageUrl, serviceKey }) {
  const headers = { authorization: `Bearer ${serviceKey}`, apikey: serviceKey }
  const objectUrl = path => `${storageUrl}/object/ledger/${path.split('/').map(part => encodeURIComponent(part)).join('/')}`

  app.addContentTypeParser(
    ['application/pdf', 'image/jpeg', 'image/png', 'image/webp', 'application/octet-stream'],
    { parseAs: 'buffer', bodyLimit: MAX_FILE + 1024 },
    (_req, body, done) => done(null, body),
  )

  const needVault = () => {
    if (!vault.configured) {
      throw new HttpError(503, 'Der Schlüssel für vertrauliche Daten fehlt auf dem Server (DATA_KEY).')
    }
  }

  app.post('/api/ledger/statements', async (req, reply) => {
    needVault()
    const { org, account, from, to, closing, name } = req.query
    const bytes = req.body
    if (!UUID.test(org ?? '') || !UUID.test(account ?? '') || !DAY.test(from ?? '') || !DAY.test(to ?? '') || to < from || !Buffer.isBuffer(bytes) || bytes.length === 0) {
      throw new HttpError(400, 'Bitte Konto und Zeitraum des Auszugs angeben.')
    }
    const closingCents = closing === undefined || closing === '' ? null : Number(closing)
    if (closingCents !== null && !Number.isSafeInteger(closingCents)) {
      throw new HttpError(400, 'Ungültiger Endsaldo.')
    }
    if (bytes.length > MAX_FILE) {
      throw new HttpError(413, 'Die Datei ist größer als 10 MB.')
    }
    const kind = sniff(bytes)
    if (!kind) {
      throw new HttpError(415, 'Erlaubt sind PDF-Dateien und Bilder (JPEG, PNG, WebP).')
    }
    const id = randomUUID()
    const path = `${org}/statements/${id}`
    const fileName = cleanName(name, kind.ext)
    // the row first, as the user: row-level security decides (ledger.write); the file follows
    await db.asUser(req.claims, tx => tx`
      insert into public.ledger_statements (id, organization_id, account_id, period_from, period_to, closing_cents, name, mime_type, size, storage_path, created_by)
      values (${id}, ${org}, ${account}, ${from}, ${to}, ${closingCents}, ${fileName}, ${kind.mime}, ${bytes.length}, ${path}, ${req.claims.sub})`)
    try {
      const res = await fetch(objectUrl(path), {
        method: 'POST', headers: { ...headers, 'content-type': 'application/octet-stream' },
        body: vault.sealBytes(bytes, context(org, 'ledger-statement', id)),
      })
      if (!res.ok) {
        throw new Error(`storage ${res.status}`)
      }
    } catch (error) {
      await db.asService(tx => tx`delete from public.ledger_statements where id = ${id}`)
      req.log.error({ err: String(error) }, 'statement upload failed')
      throw new HttpError(502, 'Der Kontoauszug konnte nicht gespeichert werden. Bitte versuch es noch einmal.')
    }
    await db.logEvent(org, req.claims.sub, 'ledger.statement.upload', 'ledger', fileName, { size: bytes.length }, { statement_id: id })
    return reply.code(201).send({ id, name: fileName })
  })

  app.get('/api/ledger/statements/:id', async (req, reply) => {
    needVault()
    const { id } = req.params
    if (!UUID.test(id)) {
      throw new HttpError(400, 'Ungültige Anfrage.')
    }
    // as the user: no row, no file
    const [file] = await db.asUser(req.claims, tx => tx`
      select id, organization_id, name, mime_type, storage_path from public.ledger_statements where id = ${id}`)
    if (!file) {
      throw new HttpError(404, 'Diesen Kontoauszug gibt es nicht, oder du darfst ihn nicht sehen.')
    }
    const res = await fetch(objectUrl(file.storage_path), { headers })
    if (!res.ok) {
      throw new HttpError(404, 'Der Kontoauszug fehlt im Speicher.')
    }
    let bytes
    try {
      bytes = vault.openBytes(Buffer.from(await res.arrayBuffer()), context(file.organization_id, 'ledger-statement', file.id))
    } catch (error) {
      req.log.error({ err: String(error), file: id }, 'statement cannot be decrypted (DATA_KEY changed?)')
      throw new HttpError(500, 'Der Kontoauszug lässt sich nicht entschlüsseln.')
    }
    await db.logEvent(file.organization_id, req.claims.sub, 'ledger.statement.read', 'ledger', file.name, {}, { statement_id: file.id })
    const inline = req.query.inline === '1'
    return reply
      .header('content-type', file.mime_type)
      .header('content-disposition', `${inline ? 'inline' : 'attachment'}; filename*=UTF-8''${encodeURIComponent(file.name)}`)
      .header('cache-control', 'no-store')
      .header('x-content-type-options', 'nosniff')
      .send(bytes)
  })

  app.delete('/api/ledger/statements/:id', async (req, reply) => {
    const { id } = req.params
    if (!UUID.test(id)) {
      throw new HttpError(400, 'Ungültige Anfrage.')
    }
    // as the user; the database refuses it for a reviewed statement
    const [gone] = await db.asUser(req.claims, tx => tx`delete from public.ledger_statements where id = ${id} returning organization_id, storage_path, name`)
    if (!gone) {
      throw new HttpError(404, 'Diesen Kontoauszug gibt es nicht, oder du darfst ihn nicht löschen.')
    }
    const res = await fetch(objectUrl(gone.storage_path), { method: 'DELETE', headers })
    if (!res.ok && res.status !== 404) {
      req.log.warn({ status: res.status, path: gone.storage_path }, 'statement object not deleted')
    }
    await db.logEvent(gone.organization_id, req.claims.sub, 'ledger.statement.delete', 'ledger', gone.name, {}, { statement_id: id })
    return reply.code(204).send()
  })
}
