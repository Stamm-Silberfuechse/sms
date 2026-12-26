// Video frames and covers (#70):
//   GET  /api/videos/:id/frame?at=&size=   one frame as JPEG (whoever may see the video): the timeline when picking a cover
//   POST /api/videos/:id/poster            { at }: the frame at `at` s becomes the cover (whoever may edit the video; also
//                                          right after an upload whose poster the browser could not draw)
// The database decides who may see and edit (RLS of gallery_photos, as the user); the files are written with the service key.
import { HttpError } from '../errors.js'
import { createFrames } from '../frames.js'

const UUID = /^[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}$/i
const SIZES = new Set([160, 320, 640])

/** "<id>.mp4" -> "<id>-md.jpg" (the 1024 px poster; the 480 px one is the row's thumbnail_path) */
export const mediumOf = path => path.replace(/\.[^./]+$/, '-md.jpg')

/** seconds from a query or body value, or null */
export function seconds (value) {
  const n = Number(value)
  return value !== '' && value !== null && value !== undefined && Number.isFinite(n) && n >= 0 && n < 24 * 3600 ? n : null
}

export default async function videos (app, { db, storageUrl, serviceKey, frames = createFrames({ storageUrl, serviceKey }), fetchImpl = fetch }) {
  const headers = { authorization: `Bearer ${serviceKey}`, apikey: serviceKey }

  async function visible (req) {
    if (!UUID.test(req.params.id)) {
      throw new HttpError(404, 'Dieses Video gibt es nicht.')
    }
    const [video] = await db.asUser(req.claims, tx => tx`
      select id, organization_id, path, thumbnail_path, duration, width, height from public.gallery_photos where id = ${req.params.id} and kind = 'video'`)
    if (!video) {
      throw new HttpError(404, 'Dieses Video gibt es nicht.')
    }
    return video
  }

  async function store (path, body) {
    const res = await fetchImpl(`${storageUrl}/object/gallery/${path.split('/').map(part => encodeURIComponent(part)).join('/')}`, {
      method: 'POST', headers: { ...headers, 'content-type': 'image/jpeg', 'x-upsert': 'true', 'cache-control': 'max-age=3600' }, body,
    })
    if (!res.ok) {
      throw new Error(`storage ${res.status}`)
    }
  }

  app.get('/api/videos/:id/frame', async (req, reply) => {
    const video = await visible(req)
    const at = seconds(req.query.at) ?? 0
    const size = SIZES.has(Number(req.query.size)) ? Number(req.query.size) : 320
    let jpeg
    try {
      jpeg = await frames.frame(video.path, at, size)
    } catch (error) {
      req.log.warn({ id: video.id, at, err: error.message }, 'video frame failed')
      throw new HttpError(422, 'Aus diesem Video lässt sich kein Bild lesen.')
    }
    return reply.header('content-type', 'image/jpeg').header('cache-control', 'private, max-age=3600').send(jpeg)
  })

  app.post('/api/videos/:id/poster', async req => {
    const video = await visible(req)
    const at = seconds(req.body?.at)
    if (at === null) {
      throw new HttpError(400, 'Bitte eine Stelle im Video wählen.')
    }
    // the right to edit, checked by the database before anything is cut or written
    const [allowed] = await db.asUser(req.claims, tx => tx`
      update public.gallery_photos set poster_at = ${at} where id = ${video.id} returning id`)
    if (!allowed) {
      throw new HttpError(403, 'Das Cover dürfen nur Galerie-Verantwortliche und wer das Video hochgeladen hat ändern.')
    }
    let poster, duration
    try {
      [poster, duration] = await Promise.all([frames.poster(video.path, at), video.duration ? Promise.resolve(video.duration) : frames.duration(video.path).catch(() => null)])
    } catch (error) {
      req.log.warn({ id: video.id, at, err: error.message }, 'video poster failed')
      throw new HttpError(422, 'Aus diesem Video lässt sich kein Bild lesen.')
    }
    await store(mediumOf(video.path), poster.medium)
    await store(video.thumbnail_path, poster.thumb)
    // size and length where the browser could not read them (a video it could not decode)
    const [row] = await db.asService(tx => tx`
      update public.gallery_photos set
        width = coalesce(width, ${poster.width ?? null}), height = coalesce(height, ${poster.height ?? null}), duration = coalesce(duration, ${duration ?? null})
      where id = ${video.id} returning id, poster_at, width, height, duration`)
    req.log.info({ id: video.id, at, by: req.claims.sub }, 'video cover set')
    return row
  })
}
