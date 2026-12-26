// Files live in private buckets; the browser gets short-lived signed URLs to show or download them.
import { supabase } from '@/plugins/supabase'

const LIFETIME = 3600
const cache = new Map<string, { url: string, until: number }>()
// smaller copies (-sm, -md) the server said it doesn't have (uploads from before they existed): not asked for again for a while.
// Only those: an original or thumbnail that is missing now may be there a moment later (upload in progress).
const absent = new Map<string, number>()
const ABSENT_FOR = 10 * 60 * 1000
const isCopy = (path: string) => /-(?:sm|md)\.jpg$/i.test(path)
const known = (bucket: string, path: string) => (absent.get(`${bucket}/${path}`) ?? 0) > Date.now()

// single requests within the same tick are collected into one batch per bucket (lists of avatars)
const pending = new Map<string, { paths: Set<string>, promise: Promise<void> }>()

function batch (bucket: string, path: string): Promise<void> {
  let entry = pending.get(bucket)
  if (!entry) {
    const paths = new Set<string>()
    entry = {
      paths,
      promise: Promise.resolve().then(async () => {
        pending.delete(bucket)
        await fetchSigned(bucket, [...paths])
      }),
    }
    pending.set(bucket, entry)
  }
  entry.paths.add(path)
  return entry.promise
}

async function fetchSigned (bucket: string, paths: string[]) {
  const { data, error } = await supabase.storage.from(bucket).createSignedUrls(paths, LIFETIME)
  if (error) {
    console.error(error)
  }
  const now = Date.now()
  for (const item of data ?? []) {
    if (item.signedUrl && item.path) {
      cache.set(`${bucket}/${item.path}`, { url: item.signedUrl, until: now + (LIFETIME - 300) * 1000 })
    } else if (item.path && isCopy(item.path)) {
      absent.set(`${bucket}/${item.path}`, now + ABSENT_FOR)
    }
  }
}

/** Signed URLs for many objects of one bucket at once (cached until shortly before they expire). */
export async function signedUrls (bucket: string, paths: string[]): Promise<Record<string, string>> {
  paths = paths.filter(p => !known(bucket, p))
  if (paths.length === 1) {
    const hit = cache.get(`${bucket}/${paths[0]}`)
    if (!hit || hit.until < Date.now()) {
      await batch(bucket, paths[0]!)
    }
  }
  const now = Date.now()
  const missing = [...new Set(paths)].filter(p => (cache.get(`${bucket}/${p}`)?.until ?? 0) < now)
  if (missing.length > 0) {
    await fetchSigned(bucket, missing)
  }
  return Object.fromEntries(paths.flatMap(p => {
    const hit = cache.get(`${bucket}/${p}`)
    return hit ? [[p, hit.url]] : []
  }))
}

/** forget the signed URLs of files that were replaced under the same name (a video's new cover): the next request signs anew */
export function forgetSigned (bucket: string, paths: string[]) {
  for (const p of paths) {
    cache.delete(`${bucket}/${p}`)
    absent.delete(`${bucket}/${p}`)
  }
}

/** "Foto (1).JPG" -> "foto-1.jpg": safe object names */
export function safeFileName (name: string): string {
  const dot = name.lastIndexOf('.')
  const base = (dot > 0 ? name.slice(0, dot) : name).normalize('NFKD').replace(/\p{Mn}/gu, '')
  const ext = dot > 0 ? name.slice(dot + 1).toLowerCase().replace(/[^a-z0-9]/g, '') : ''
  const clean = base.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'datei'
  return ext ? `${clean}.${ext}` : clean
}

export function formatSize (bytes: number): string {
  if (!bytes) {
    return '0 KB'
  }
  if (bytes < 1024 * 1024) {
    return `${Math.max(1, Math.round(bytes / 1024))} KB`
  }
  return `${(bytes / 1024 / 1024).toFixed(1).replace('.', ',')} MB`
}
