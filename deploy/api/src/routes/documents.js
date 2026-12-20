// Files per member (#141): documents like the photo consent or a police certificate. Stored encrypted (vault.js) in the private
// bucket "documents"; the database holds the directory (public.person_files) and decides who may read (documents.read) and write
// (documents.write), as the user. Every read, upload and delete is logged (Verwaltung → Protokoll).
//   POST   /api/documents/persons/:id?tag=<tag id>&name=<file name>   the file as the request body (pdf, jpeg, png, webp; 10 MB)
//   GET    /api/documents/:id                                          the decrypted file (?inline=1 to show it in the browser)
//   DELETE /api/documents/:id
import { randomUUID } from 'node:crypto'
import { HttpError } from '../errors.js'
import { context } from '../vault.js'

export const MAX_FILE = 10 * 1024 * 1024
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/** what the bytes really are, from the first bytes (the declared type is not trusted) */
export function sniff (bytes) {
  const b = Buffer.from(bytes.subarray(0, 12))
  if (b.subarray(0, 5).toString() === '%PDF-') {
    return { mime: 'application/pdf', ext: 'pdf' }
  }
  if (b[0] === 0xFF && b[1] === 0xD8 && b[2] === 0xFF) {
    return { mime: 'image/jpeg', ext: 'jpg' }
  }
  if (b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A]))) {
    return { mime: 'image/png', ext: 'png' }
  }
  if (b.subarray(0, 4).toString() === 'RIFF' && b.subarray(8, 12).toString() === 'WEBP') {
    return { mime: 'image/webp', ext: 'webp' }
  }
  return null
}

/** a file name that is safe to show and to put into a header */
export function cleanName (name, ext) {
  // control characters (also line breaks) and the characters of paths are replaced
  const base = Array.from(String(name ?? ''), c => (c.codePointAt(0) < 32 || String.raw`\/:*?"<>|`.includes(c) ? '_' : c)).join('').trim().slice(0, 150) || 'Datei'
  return base.toLowerCase().endsWith(`.${ext}`) ? base : `${base}.${ext}`
}

export default async function documents (app, { db, vault, storageUrl, serviceKey }) {
  const headers = { authorization: `Bearer ${serviceKey}`, apikey: serviceKey }
  const objectUrl = path => `${storageUrl}/object/documents/${path.split('/').map(part => encodeURIComponent(part)).join('/')}`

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

  app.post('/api/documents/persons/:id', async (req, reply) => {
    needVault()
    const { id: person } = req.params
    const { tag, name } = req.query
    const bytes = req.body
    if (!UUID.test(person) || !UUID.test(tag ?? '') || !Buffer.isBuffer(bytes) || bytes.length === 0) {
      throw new HttpError(400, 'Ungültige Anfrage.')
    }
    if (bytes.length > MAX_FILE) {
      throw new HttpError(413, 'Die Datei ist größer als 10 MB.')
    }
    const kind = sniff(bytes)
    if (!kind) {
      throw new HttpError(415, 'Erlaubt sind PDF-Dateien und Bilder (JPEG, PNG, WebP).')
    }
    const [who] = await db.asService(tx => tx`select organization_id as org, first_name, last_name from public.persons where id = ${person}`)
    if (!who) {
      throw new HttpError(404, 'Dieses Mitglied gibt es nicht.')
    }
    const id = randomUUID()
    const path = `${who.org}/${person}/${id}`
    const fileName = cleanName(name, kind.ext)
    // the row first, as the user: row-level security decides (documents.write); the file follows
    const [tagRow] = await db.asService(tx => tx`select name from public.file_tags where id = ${tag} and organization_id = ${who.org}`)
    if (!tagRow) {
      throw new HttpError(400, 'Diesen Tag gibt es nicht.')
    }
    await db.asUser(req.claims, tx => tx`
      insert into public.person_files (id, organization_id, person_id, tag_id, name, mime_type, size, storage_path, created_by)
      values (${id}, ${who.org}, ${person}, ${tag}, ${fileName}, ${kind.mime}, ${bytes.length}, ${path}, ${req.claims.sub})`)
    try {
      const res = await fetch(objectUrl(path), {
        method: 'POST', headers: { ...headers, 'content-type': 'application/octet-stream' },
        body: vault.sealBytes(bytes, context(who.org, 'documents', id)),
      })
      if (!res.ok) {
        throw new Error(`storage ${res.status}`)
      }
    } catch (error) {
      await db.asService(tx => tx`delete from public.person_files where id = ${id}`)
      req.log.error({ err: String(error) }, 'document upload failed')
      throw new HttpError(502, 'Die Datei konnte nicht gespeichert werden. Bitte versuch es noch einmal.')
    }
    await db.logEvent(who.org, req.claims.sub, 'document.upload', 'privacy', `${tagRow.name}: ${who.first_name} ${who.last_name}`,
      { tag: tagRow.name, size: bytes.length }, { person_id: person, file_id: id })
    return reply.code(201).send({ id, name: fileName, mime_type: kind.mime, size: bytes.length })
  })

  app.get('/api/documents/:id', async (req, reply) => {
    needVault()
    const { id } = req.params
    if (!UUID.test(id)) {
      throw new HttpError(400, 'Ungültige Anfrage.')
    }
    // as the user: no row, no file
    const [file] = await db.asUser(req.claims, tx => tx`
      select f.id, f.organization_id, f.person_id, f.name, f.mime_type, f.storage_path, t.name as tag, p.first_name, p.last_name
      from public.person_files f join public.file_tags t on t.id = f.tag_id
      left join public.persons p on p.id = f.person_id
      where f.id = ${id}`)
    if (!file) {
      throw new HttpError(404, 'Diese Datei gibt es nicht, oder du darfst sie nicht sehen.')
    }
    const res = await fetch(objectUrl(file.storage_path), { headers })
    if (!res.ok) {
      throw new HttpError(404, 'Die Datei fehlt im Speicher.')
    }
    let bytes
    try {
      bytes = vault.openBytes(Buffer.from(await res.arrayBuffer()), context(file.organization_id, 'documents', file.id))
    } catch (error) {
      req.log.error({ err: String(error), file: id }, 'document cannot be decrypted (DATA_KEY changed?)')
      throw new HttpError(500, 'Die Datei lässt sich nicht entschlüsseln.')
    }
    await db.logEvent(file.organization_id, req.claims.sub, 'document.read', 'privacy', `${file.tag}: ${file.first_name} ${file.last_name}`,
      { tag: file.tag }, { person_id: file.person_id, file_id: file.id })
    const inline = req.query.inline === '1' && ['application/pdf', 'image/jpeg', 'image/png', 'image/webp'].includes(file.mime_type)
    return reply
      .header('content-type', file.mime_type)
      .header('content-disposition', `${inline ? 'inline' : 'attachment'}; filename*=UTF-8''${encodeURIComponent(file.name)}`)
      .header('cache-control', 'no-store')
      .header('x-content-type-options', 'nosniff')
      .send(bytes)
  })

  app.delete('/api/documents/:id', async (req, reply) => {
    const { id } = req.params
    if (!UUID.test(id)) {
      throw new HttpError(400, 'Ungültige Anfrage.')
    }
    const [gone] = await db.asUser(req.claims, tx => tx`
      delete from public.person_files f where f.id = ${id}
      returning f.organization_id, f.person_id, f.storage_path, f.name,
        (select t.name from public.file_tags t where t.id = f.tag_id) as tag`)
    if (!gone) {
      throw new HttpError(404, 'Diese Datei gibt es nicht, oder du darfst sie nicht löschen.')
    }
    const res = await fetch(objectUrl(gone.storage_path), { method: 'DELETE', headers })
    if (!res.ok && res.status !== 404) {
      // the row is gone; the leftover is an orphan and goes with the next cleanup
      req.log.warn({ status: res.status, path: gone.storage_path }, 'document object not deleted')
    }
    await db.logEvent(gone.organization_id, req.claims.sub, 'document.delete', 'privacy', `${gone.tag}: ${gone.name}`,
      { tag: gone.tag }, { person_id: gone.person_id, file_id: id })
    return reply.code(204).send()
  })
}
