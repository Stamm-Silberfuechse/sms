// Image handling in the browser: photos are shrunk before they leave the device (phones produce
// 5-15 MB per photo), avatars are cropped to a square, and the capture time is read from EXIF.
import { parse } from 'exifr'

/**
 * Sizes of the stored copies. Next to the original (avatar 512 px, gallery photo 2048 px) a smaller copy is
 * stored for what lists and walls show; the names follow the original ("<id>.jpg" -> "<id>-sm.jpg").
 */
export const AVATAR_SIZE = 512
export const AVATAR_SMALL = 128
export const PHOTO_MEDIUM = 1024

/** path of the smaller copy of an original ("a/b.jpg", "sm" -> "a/b-sm.jpg"; a video's poster: "a/b.mp4", "md" -> "a/b-md.jpg") */
export function variantPath (path: string, variant: 'sm' | 'md' | 'thumb'): string {
  return path.replace(/\.(?:jpg|mp4|mov|webm)$/i, `-${variant}.jpg`)
}

async function bitmapOf (file: Blob): Promise<ImageBitmap> {
  return createImageBitmap(file, { imageOrientation: 'from-image' })
}

function toJpeg (canvas: HTMLCanvasElement, quality: number): Promise<Blob> {
  return new Promise((resolve, reject) => canvas.toBlob(
    blob => blob ? resolve(blob) : reject(new Error('Bild konnte nicht umgewandelt werden')),
    'image/jpeg', quality))
}

/** JPEG of the image, at most `max` pixels on the longer side (orientation from EXIF applied). */
export async function resizeImage (file: Blob, max: number, quality = 0.82): Promise<Blob> {
  return (await resizeWithSize(file, max, quality)).blob
}

export async function resizeWithSize (file: Blob, max: number, quality = 0.82): Promise<{ blob: Blob, width: number, height: number }> {
  const bitmap = await bitmapOf(file)
  const scale = Math.min(1, max / Math.max(bitmap.width, bitmap.height))
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(bitmap.width * scale)
  canvas.height = Math.round(bitmap.height * scale)
  const ctx = canvas.getContext('2d')!
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
  bitmap.close()
  return { blob: await toJpeg(canvas, quality), width: canvas.width, height: canvas.height }
}

/** square crop: (x, y) top left and size, in pixels of the (orientation-corrected) original */
export interface SquareCrop { x: number, y: number, size: number }

export async function cropSquare (file: Blob, crop: SquareCrop, out = 512, quality = 0.85): Promise<Blob> {
  const bitmap = await bitmapOf(file)
  const canvas = document.createElement('canvas')
  canvas.width = out
  canvas.height = out
  const ctx = canvas.getContext('2d')!
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(bitmap, crop.x, crop.y, crop.size, crop.size, 0, 0, out, out)
  bitmap.close()
  return toJpeg(canvas, quality)
}

export interface PhotoMeta { takenAt: Date | null, source: 'exif' | 'file', camera: string }

/** "2025:06:07 10:11:12" (+ "+02:00" when the camera wrote an offset) as the exact moment, else local time */
export function parseExifDate (text: unknown, offset?: unknown): Date | null {
  const m = typeof text === 'string' ? /^(\d{4}):(\d{2}):(\d{2}) (\d{2}):(\d{2}):(\d{2})/.exec(text) : null
  if (!m) {
    return null
  }
  const [y, mo, d, h, mi, sec] = m.slice(1).map(Number) as [number, number, number, number, number, number]
  const zone = typeof offset === 'string' ? /^([+-])(\d{2}):(\d{2})$/.exec(offset) : null
  if (zone) {
    const minutes = (zone[1] === '-' ? -1 : 1) * (Number(zone[2]) * 60 + Number(zone[3]))
    return new Date(Date.UTC(y, mo - 1, d, h, mi, sec) - minutes * 60_000)
  }
  return new Date(y, mo - 1, d, h, mi, sec)
}

/** "Apple iPhone 14" (not "Apple Apple iPhone 14") */
export function cameraName (make: unknown, model: unknown): string {
  const mk = typeof make === 'string' ? make.trim() : ''
  const md = typeof model === 'string' ? model.trim() : ''
  if (!mk || md.toLowerCase().startsWith(mk.toLowerCase())) {
    return md || mk
  }
  return md ? `${mk} ${md}` : mk
}

/** capture time and camera from EXIF (JPEG, HEIC, PNG, WebP); without a date the file's date is used */
export async function photoMeta (file: File): Promise<PhotoMeta> {
  try {
    const heic = /heic|heif/i.test(file.type) || /\.hei[cf]$/i.test(file.name)
    const buffer = await file.slice(0, heic ? file.size : 256 * 1024).arrayBuffer()
    const tags = await parse(buffer, { pick: ['DateTimeOriginal', 'CreateDate', 'OffsetTimeOriginal', 'Make', 'Model'], reviveValues: false })
    const takenAt = parseExifDate(tags?.DateTimeOriginal ?? tags?.CreateDate, tags?.OffsetTimeOriginal)
    if (takenAt) {
      return { takenAt, source: 'exif', camera: cameraName(tags?.Make, tags?.Model) }
    }
  } catch {
    // no or broken metadata
  }
  return { takenAt: new Date(file.lastModified), source: 'file', camera: '' }
}

/** runs tasks with limited parallelism, reporting progress */
export async function runQueue<T> (items: T[], worker: (item: T) => Promise<void>, onProgress: (done: number) => void, parallel = 3) {
  let next = 0
  let done = 0
  const errors: unknown[] = []
  async function lane () {
    while (next < items.length) {
      const item = items[next++]!
      try {
        await worker(item)
      } catch (error) {
        errors.push(error)
      }
      onProgress(++done)
    }
  }
  await Promise.all(Array.from({ length: Math.min(parallel, items.length) }, lane))
  return errors
}

/** square from the middle of the image (for profile pictures without a crop dialog) */
export async function centerSquare (file: Blob, out = 512, quality = 0.85): Promise<Blob> {
  const bitmap = await bitmapOf(file)
  const size = Math.min(bitmap.width, bitmap.height)
  const crop = { x: (bitmap.width - size) / 2, y: (bitmap.height - size) / 2, size }
  bitmap.close()
  return cropSquare(file, crop, out, quality)
}
