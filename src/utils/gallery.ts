// Galleries: one per event (created with the first photo), photos in bucket "gallery".
import type { Gallery, GalleryPhoto, Permission } from '@/types/db'
import { supabase } from '@/plugins/supabase'
import { PHOTO_MEDIUM, photoMeta, resizeImage, resizeWithSize, variantPath } from './images'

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
