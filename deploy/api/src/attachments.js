// Storage paths of newsletter attachments. The path comes from a JSON column that writers of newsletters can edit, and sms-api
// fetches it with the service key, so it has to stay inside the mail's own organization: <organization>/<folder>/.../<file>,
// no "." or ".." parts (fetch would resolve them and reach other buckets).
import { HttpError } from './errors.js'

export function attachmentPath (organizationId, path) {
  const parts = typeof path === 'string' ? path.split('/') : []
  const ok = parts.length >= 2 && parts[0] === organizationId && parts.every(p => p !== '' && p !== '.' && p !== '..')
  if (!ok) {
    throw new HttpError(422, 'Ein Anhang dieser Mail hat einen ungültigen Pfad.')
  }
  return parts.map(part => encodeURIComponent(part)).join('/')
}
