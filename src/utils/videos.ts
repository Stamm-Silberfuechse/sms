// Videos in galleries (#4): stored as recorded (no transcoding), with a poster frame drawn by the browser.
// The capture time comes from the MP4/MOV container (the "mvhd" box), the poster from the video element.

import { variantPath } from './images'

/** largest video file (the bucket "gallery" has the same limit) */
export const MAX_VIDEO_BYTES = 500 * 1024 * 1024

export interface VideoType { ext: 'mp4' | 'mov' | 'webm', mime: 'video/mp4' | 'video/quicktime' | 'video/webm' }

/** stored extension and type of a video file (from its type, else its name); null for anything else */
export function videoType (file: { type: string, name: string }): VideoType | null {
  const ext = /\.([^./]+)$/.exec(file.name)?.[1]?.toLowerCase() ?? ''
  if (file.type === 'video/quicktime' || ext === 'mov') {
    return { ext: 'mov', mime: 'video/quicktime' }
  }
  if (file.type === 'video/webm' || ext === 'webm') {
    return { ext: 'webm', mime: 'video/webm' }
  }
  if (['video/mp4', 'video/x-m4v'].includes(file.type) || ext === 'mp4' || ext === 'm4v') {
    return { ext: 'mp4', mime: 'video/mp4' }
  }
  return null
}

/** is this gallery item a video? (by its kind, or by the file name where only the path is known) */
export function isVideo (item: { kind?: string | null, path: string }): boolean {
  return item.kind === 'video' || /\.(?:mp4|mov|webm)$/i.test(item.path)
}

/** the picture to show for an item in full: a photo itself, a video's 1024 px poster frame (tagging, neighbours in the lightbox) */
export function picturePath (item: { kind?: string | null, path: string }): string {
  return isVideo(item) ? variantPath(item.path, 'md') : item.path
}

/** "0:07", "1:05:09" */
export function formatDuration (seconds: number | null | undefined): string {
  if (seconds === null || seconds === undefined || !Number.isFinite(seconds)) {
    return ''
  }
  const total = Math.round(seconds)
  const h = Math.floor(total / 3600)
  const m = Math.floor((total % 3600) / 60)
  const s = String(total % 60).padStart(2, '0')
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${s}` : `${m}:${s}`
}

/** reads `length` bytes at `offset` (fewer at the end of the file) */
export type ByteReader = (offset: number, length: number) => Promise<Uint8Array>

export interface Mp4Meta { takenAt: Date | null, duration: number | null }

// seconds between 1904-01-01 (the QuickTime epoch) and 1970-01-01
const QT_EPOCH = 2_082_844_800

function boxHeader (bytes: Uint8Array, at: number): { size: number, type: string, header: number } | null {
  if (bytes.length < at + 8) {
    return null
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  let size = view.getUint32(at)
  const type = String.fromCodePoint(...bytes.subarray(at + 4, at + 8))
  let header = 8
  if (size === 1) {
    if (bytes.length < at + 16) {
      return null
    }
    size = Number(view.getBigUint64(at + 8))
    header = 16
  }
  return { size, type, header }
}

/** creation time and duration from an "mvhd" box body (version 0: 32-bit fields, version 1: 64-bit) */
export function parseMvhd (body: Uint8Array): Mp4Meta {
  const view = new DataView(body.buffer, body.byteOffset, body.byteLength)
  const version = body[0]
  let created: number, timescale: number, length: number
  if (version === 1) {
    if (body.length < 32) {
      return { takenAt: null, duration: null }
    }
    created = Number(view.getBigUint64(4))
    timescale = view.getUint32(20)
    length = Number(view.getBigUint64(24))
  } else {
    if (body.length < 20) {
      return { takenAt: null, duration: null }
    }
    created = view.getUint32(4)
    timescale = view.getUint32(12)
    length = view.getUint32(16)
  }
  // 0 means "unknown"; a value before 2000 is a camera without a set clock
  const unix = created - QT_EPOCH
  const takenAt = created > 0 && unix > 946_684_800 ? new Date(unix * 1000) : null
  return { takenAt, duration: timescale > 0 ? length / timescale : null }
}

/**
 * Capture time and duration of an MP4/MOV file: walks the top-level boxes (ftyp, mdat, moov, ... — "moov" may come
 * after the media data at the end of the file) and reads the "mvhd" box at the start of "moov". Reads only box headers
 * and a few KB, never the whole file.
 */
export async function readMp4Meta (read: ByteReader, size: number): Promise<Mp4Meta> {
  let at = 0
  for (let guard = 0; at + 8 <= size && guard < 64; guard++) {
    const head = boxHeader(await read(at, 16), 0)
    if (!head || (head.size > 0 && head.size < head.header)) {
      break
    }
    const end = head.size === 0 ? size : at + head.size
    if (head.type === 'moov') {
      const moov = await read(at + head.header, Math.min(end - at - head.header, 64 * 1024))
      for (let inner = 0; inner + 8 <= moov.length;) {
        const child = boxHeader(moov, inner)
        if (!child || child.size < child.header) {
          break
        }
        if (child.type === 'mvhd') {
          return parseMvhd(moov.subarray(inner + child.header, inner + child.size))
        }
        inner += child.size
      }
      break
    }
    at = end
  }
  return { takenAt: null, duration: null }
}

/** capture time and duration of a video file (null where the container doesn't say) */
export async function videoMeta (file: Blob): Promise<Mp4Meta> {
  try {
    return await readMp4Meta(async (offset, length) => new Uint8Array(await file.slice(offset, offset + length).arrayBuffer()), file.size)
  } catch {
    return { takenAt: null, duration: null }
  }
}

export interface VideoPoster { medium: Blob, thumb: Blob, width: number | null, height: number | null, duration: number | null, decoded: boolean }

function toJpeg (canvas: HTMLCanvasElement, quality: number): Promise<Blob> {
  return new Promise((resolve, reject) => canvas.toBlob(
    blob => blob ? resolve(blob) : reject(new Error('Vorschaubild konnte nicht erstellt werden')), 'image/jpeg', quality))
}

function scaled (source: CanvasImageSource, width: number, height: number, max: number, quality: number): Promise<Blob> {
  const scale = Math.min(1, max / Math.max(width, height))
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(width * scale))
  canvas.height = Math.max(1, Math.round(height * scale))
  const ctx = canvas.getContext('2d')!
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(source, 0, 0, canvas.width, canvas.height)
  return toJpeg(canvas, quality)
}

/** a neutral 16:9 poster for videos this browser can't decode (e.g. HEVC on some systems): dark with a play sign */
async function placeholder (max: number): Promise<Blob> {
  const canvas = document.createElement('canvas')
  canvas.width = max
  canvas.height = Math.round(max * 9 / 16)
  const ctx = canvas.getContext('2d')!
  ctx.fillStyle = '#263238'
  ctx.fillRect(0, 0, canvas.width, canvas.height)
  const r = canvas.height / 6
  ctx.fillStyle = 'rgba(255, 255, 255, 0.85)'
  ctx.beginPath()
  ctx.moveTo(canvas.width / 2 - r * 0.6, canvas.height / 2 - r)
  ctx.lineTo(canvas.width / 2 + r, canvas.height / 2)
  ctx.lineTo(canvas.width / 2 - r * 0.6, canvas.height / 2 + r)
  ctx.closePath()
  ctx.fill()
  return toJpeg(canvas, 0.8)
}

function once (target: EventTarget, ok: string, timeout: number): Promise<void> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => done(new Error('timeout')), timeout)
    const fail = () => done(new Error('video error'))
    const pass = () => done()
    function done (error?: Error) {
      clearTimeout(timer)
      target.removeEventListener(ok, pass)
      target.removeEventListener('error', fail)
      if (error) {
        reject(error)
      } else {
        resolve()
      }
    }
    target.addEventListener(ok, pass)
    target.addEventListener('error', fail)
  })
}

/**
 * Poster frames (1024 px and 480 px JPEG) from the frame at about half a second, plus size and duration, drawn from a
 * video element. A video the browser can't decode gets a neutral poster (`decoded: false`); it is uploaded anyway.
 */
export async function videoPoster (file: Blob, mediumSize = 1024, thumbSize = 480): Promise<VideoPoster> {
  const url = URL.createObjectURL(file)
  const video = document.createElement('video')
  video.muted = true
  video.playsInline = true
  video.preload = 'auto'
  try {
    const loaded = once(video, 'loadeddata', 15_000)
    video.src = url
    await loaded
    const duration = Number.isFinite(video.duration) ? video.duration : null
    const seeked = once(video, 'seeked', 15_000)
    video.currentTime = Math.min(0.5, (duration ?? 1) / 2)
    await seeked
    const width = video.videoWidth
    const height = video.videoHeight
    if (!width || !height) {
      throw new Error('no picture')
    }
    const [medium, thumb] = await Promise.all([scaled(video, width, height, mediumSize, 0.8), scaled(video, width, height, thumbSize, 0.75)])
    return { medium, thumb, width, height, duration, decoded: true }
  } catch {
    const [medium, thumb] = await Promise.all([placeholder(mediumSize), placeholder(thumbSize)])
    return { medium, thumb, width: null, height: null, duration: null, decoded: false }
  } finally {
    video.removeAttribute('src')
    video.load()
    URL.revokeObjectURL(url)
  }
}
