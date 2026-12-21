// Removes the files of an organization that no row refers to any more: photos and avatars of deleted rows, the encrypted
// documents of members who are gone, receipts of deleted drafts. Used by Verwaltung → Dateien ("Aufräumen") and by the
// nightly retention run, so files of members deleted by the retention periods (#10) go within a day.
// Files younger than a day stay: an upload in progress has no row yet.
import { HttpError } from './errors.js'

/** @returns {Promise<{ removed: number, bytes: number }>} */
export async function cleanupStorage ({ db, storageUrl, serviceKey, org, fetchImpl = fetch }) {
  const orphans = await db.asService(tx => tx`
    select bucket, name, size from app.organization_objects(${org})
    where orphan and created_at < now() - interval '1 day'`)
  const byBucket = Map.groupBy(orphans, o => o.bucket)
  const documentOrphans = await db.asService(tx => tx`
    select name, size from app.document_orphans(${org}) where created_at < now() - interval '1 day'`)
  if (documentOrphans.length > 0) {
    byBucket.set('documents', documentOrphans)
  }
  const receiptOrphans = await db.asService(tx => tx`
    select name, size from app.ledger_orphans(${org}) where created_at < now() - interval '1 day'`)
  if (receiptOrphans.length > 0) {
    byBucket.set('ledger', receiptOrphans)
  }
  let removed = 0
  let bytes = 0
  for (const [bucket, list] of byBucket) {
    for (let i = 0; i < list.length; i += 100) {
      const chunk = list.slice(i, i + 100)
      const res = await fetchImpl(`${storageUrl}/object/${bucket}`, {
        method: 'DELETE',
        headers: { 'authorization': `Bearer ${serviceKey}`, 'apikey': serviceKey, 'content-type': 'application/json' },
        body: JSON.stringify({ prefixes: chunk.map(o => o.name) }),
      })
      if (!res.ok) {
        throw new HttpError(502, 'Aufräumen fehlgeschlagen.')
      }
      removed += chunk.length
      bytes += chunk.reduce((sum, o) => sum + Number(o.size), 0)
    }
  }
  return { removed, bytes }
}
