// Galleries: one per event (created with the first photo), photos in bucket "gallery".
import type { Gallery, GalleryPhoto, Permission } from '@/types/db'
import { useConfig } from '@/config'
import { accessToken } from '@/plugins/auth'
import { supabase } from '@/plugins/supabase'
import { api } from './api'
import { PHOTO_MEDIUM, photoMeta, resizeImage, resizeWithSize, variantPath } from './images'
import { tusUpload } from './tus'
import { MAX_VIDEO_BYTES, videoMeta, videoPoster, videoType } from './videos'

/** the event's gallery, created if missing */
export async function galleryForEvent (organizationId: string, event: { id: string, title: string }): Promise<Gallery> {
  const existing = await supabase.from('galleries').select('*').eq('event_id', event.id).maybeSingle()
  if (existing.data) {
    return existing.data as Gallery
  }
  const created = await supabase.from('galleries')
    .insert({ organization_id: organizationId, event_id: event.id, title: event.title })
    .select('*')
    .single()
  if (created.error) {
    // created at the same moment by someone else
    if (created.error.code === '23505') {
      const again = await supabase.from('galleries').select('*').eq('event_id', event.id).single()
      return again.data as Gallery
    }
    throw created.error
  }
  return created.data as Gallery
}

export interface UploadExtra {
  photographerPersonId?: string | null
  photographerName?: string
}

/** shrinks and uploads one photo (2048 px, 1024 px for the wall, 480 px thumbnail), returns the stored row */
export async function uploadPhoto (gallery: Pick<Gallery, 'id' | 'organization_id'>, file: File, extra: UploadExtra = {}): Promise<GalleryPhoto> {
  const base = `${gallery.organization_id}/${gallery.id}/${crypto.randomUUID()}`
  let full, medium, thumb, meta
  try {
    [full, medium, thumb, meta] = await Promise.all([resizeWithSize(file, 2048, 0.85), resizeImage(file, PHOTO_MEDIUM, 0.8), resizeImage(file, 480, 0.75), photoMeta(file)])
  } catch (error) {
    if (/heic|heif/i.test(file.type) || /\.hei[cf]$/i.test(file.name)) {
      throw new Error('HEIC-Fotos kann dieser Browser nicht verkleinern – bitte als JPEG exportieren oder Safari nutzen.', { cause: error })
    }
    throw error
  }
  for (const [path, blob] of [[`${base}.jpg`, full.blob], [`${base}-thumb.jpg`, thumb], [variantPath(`${base}.jpg`, 'md'), medium]] as const) {
    const up = await supabase.storage.from('gallery').upload(path, blob, { contentType: 'image/jpeg' })
    if (up.error) {
      throw up.error
    }
  }
  const { data, error } = await supabase.from('gallery_photos').insert({
    organization_id: gallery.organization_id, gallery_id: gallery.id, path: `${base}.jpg`, thumbnail_path: `${base}-thumb.jpg`,
    width: full.width, height: full.height, size: full.blob.size,
    taken_at: (meta.takenAt ?? new Date(file.lastModified)).toISOString(), taken_at_source: meta.source,
    camera: meta.camera, original_name: file.name.slice(0, 200),
    photographer_person_id: extra.photographerPersonId ?? null, photographer_name: extra.photographerName ?? '',
  }).select('*').single()
  if (error) {
    await supabase.storage.from('gallery').remove([`${base}.jpg`, `${base}-thumb.jpg`, variantPath(`${base}.jpg`, 'md')])
    throw error
  }
  return data as GalleryPhoto
}

export interface VideoUploadOptions extends UploadExtra {
  /** bytes of the video sent so far */
  onProgress?: (sent: number, total: number) => void
  signal?: AbortSignal
}

/** where an unfinished upload of this file into this gallery went (to continue it after a reload) */
function videoFingerprint (gallery: Pick<Gallery, 'id'>, file: File) {
  return `${gallery.id}:${file.name}:${file.size}:${file.lastModified}`
}

function rememberedBase (key: string): string | null {
  try {
    return localStorage.getItem(key)
  } catch {
    return null
  }
}

function rememberBase (key: string, base: string | null) {
  try {
    if (base === null) {
      localStorage.removeItem(key)
    } else {
      localStorage.setItem(key, base)
    }
  } catch {
    // a reload starts the upload over
  }
}

/**
 * Uploads one video as recorded (no transcoding): poster frames drawn by the browser (480 px thumbnail, 1024 px copy, like a
 * photo's), then the file itself resumably (tus), then the row. A broken connection waits and continues; picking the same
 * file again later continues an unfinished upload.
 */
export async function uploadVideo (gallery: Pick<Gallery, 'id' | 'organization_id'>, file: File, options: VideoUploadOptions = {}): Promise<GalleryPhoto> {
  const type = videoType(file)
  if (!type) {
    throw new Error(`${file.name}: dieses Videoformat geht nicht (MP4, MOV oder WebM).`)
  }
  if (file.size > MAX_VIDEO_BYTES) {
    throw new Error(`${file.name} ist größer als ${Math.round(MAX_VIDEO_BYTES / 1024 / 1024)} MB. Kürze das Video am Handy und lade es dann hoch.`)
  }
  const fingerprint = videoFingerprint(gallery, file)
  const baseKey = `sms-video-base:${fingerprint}`
  const base = rememberedBase(baseKey) ?? `${gallery.organization_id}/${gallery.id}/${crypto.randomUUID()}`
  rememberBase(baseKey, base)
  const path = `${base}.${type.ext}`
  const [poster, meta] = await Promise.all([videoPoster(file), videoMeta(file)])
  // small files: ordinary uploads (again after a reload, so overwriting is fine)
  for (const [target, blob] of [[`${base}-thumb.jpg`, poster.thumb], [variantPath(path, 'md'), poster.medium]] as const) {
    const up = await supabase.storage.from('gallery').upload(target, blob, { contentType: 'image/jpeg', upsert: true })
    if (up.error) {
      throw up.error
    }
  }
  await tusUpload({
    endpoint: `${useConfig().supabase.url.replace(/\/$/, '')}/storage/v1/upload/resumable`,
    file,
    fingerprint,
    metadata: { bucketName: 'gallery', objectName: path, contentType: type.mime, cacheControl: '3600' },
    headers: async () => ({ 'authorization': `Bearer ${await accessToken() ?? ''}`, 'x-upsert': 'true' }),
    onProgress: options.onProgress,
    signal: options.signal,
  })
  const { data, error } = await supabase.from('gallery_photos').insert({
    organization_id: gallery.organization_id, gallery_id: gallery.id, kind: 'video', mime_type: type.mime,
    path, thumbnail_path: `${base}-thumb.jpg`,
    width: poster.width, height: poster.height, size: file.size, duration: meta.duration ?? poster.duration,
    taken_at: (meta.takenAt ?? new Date(file.lastModified)).toISOString(), taken_at_source: meta.takenAt ? 'video' : 'file',
    original_name: file.name.slice(0, 200),
    photographer_person_id: options.photographerPersonId ?? null, photographer_name: options.photographerName ?? '',
  }).select('*').single()
  rememberBase(baseKey, null)
  if (error) {
    await supabase.storage.from('gallery').remove([path, `${base}-thumb.jpg`, variantPath(path, 'md')])
    throw error
  }
  if (!poster.decoded) {
    // this browser can't decode the video (e.g. HEVC in Chrome): the server cuts the poster instead of the placeholder (#70)
    try {
      return { ...(data as GalleryPhoto), ...await api<Partial<GalleryPhoto>>(`/videos/${(data as GalleryPhoto).id}/poster`, { method: 'POST', body: JSON.stringify({ at: 0.5 }) }) }
    } catch {
      // the placeholder stays; the cover can be picked later (Details → Bearbeiten)
    }
  }
  return data as GalleryPhoto
}

export async function deletePhotos (photos: GalleryPhoto[]) {
  const { error } = await supabase.from('gallery_photos').delete().in('id', photos.map(p => p.id))
  if (error) {
    throw error
  }
  await supabase.storage.from('gallery').remove(photos.flatMap(p => [p.path, p.thumbnail_path, variantPath(p.path, 'md')]))
}

/** may this login upload photos? (gallery managers, event managers, group leaders) */
export function canUpload (session: { can: (p: Permission) => boolean, isLeader: boolean }) {
  return session.can('galleries.write') || session.can('events.write') || session.isLeader
}
