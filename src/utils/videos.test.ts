import { describe, expect, it } from 'vitest'
import { variantPath } from './images'
import { formatDuration, isVideo, parseMvhd, picturePath, readMp4Meta, videoMeta, videoType } from './videos'

const QT_EPOCH = 2_082_844_800

function box (type: string, body: Uint8Array): Uint8Array {
  const out = new Uint8Array(8 + body.length)
  new DataView(out.buffer).setUint32(0, out.length)
  out.set([...type].map(c => c.codePointAt(0)!), 4)
  out.set(body, 8)
  return out
}

function concat (...parts: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0))
  let at = 0
  for (const p of parts) {
    out.set(p, at)
    at += p.length
  }
  return out
}

/** mvhd body, version 0 (32-bit times) or 1 (64-bit) */
function mvhd (created: number, timescale: number, duration: number, version = 0): Uint8Array {
  const body = new Uint8Array(version === 1 ? 108 : 96)
  const v = new DataView(body.buffer)
  body[0] = version
  if (version === 1) {
    v.setBigUint64(4, BigInt(created))
    v.setBigUint64(12, BigInt(created))
    v.setUint32(20, timescale)
    v.setBigUint64(24, BigInt(duration))
  } else {
    v.setUint32(4, created)
    v.setUint32(8, created)
    v.setUint32(12, timescale)
    v.setUint32(16, duration)
  }
  return body
}

const reader = (bytes: Uint8Array) => async (offset: number, length: number) => bytes.slice(offset, offset + length)
const julyCamp = Date.UTC(2025, 6, 12, 9, 30) / 1000

describe('MP4/MOV metadata', () => {
  it('reads the capture time and length from mvhd, version 0 and 1', () => {
    const v0 = parseMvhd(mvhd(julyCamp + QT_EPOCH, 600, 4500))
    expect(v0.takenAt?.toISOString()).toBe('2025-07-12T09:30:00.000Z')
    expect(v0.duration).toBe(7.5)
    const v1 = parseMvhd(mvhd(julyCamp + QT_EPOCH, 1000, 61_000, 1))
    expect(v1.takenAt?.toISOString()).toBe('2025-07-12T09:30:00.000Z')
    expect(v1.duration).toBe(61)
  })

  it('treats 0 and clocks before 2000 as unknown', () => {
    expect(parseMvhd(mvhd(0, 600, 600)).takenAt).toBeNull()
    expect(parseMvhd(mvhd(QT_EPOCH + 100, 600, 600)).takenAt).toBeNull()
  })

  it('finds moov before the media data (fast start) and after it (as phones write it)', async () => {
    const moov = box('moov', concat(box('mvhd', mvhd(julyCamp + QT_EPOCH, 600, 1200)), box('trak', new Uint8Array(40))))
    const ftyp = box('ftyp', new Uint8Array(16))
    const mdat = box('mdat', new Uint8Array(200_000))
    for (const file of [concat(ftyp, moov, mdat), concat(ftyp, box('wide', new Uint8Array(0)), mdat, moov)]) {
      const meta = await readMp4Meta(reader(file), file.length)
      expect(meta.takenAt?.toISOString()).toBe('2025-07-12T09:30:00.000Z')
      expect(meta.duration).toBe(2)
    }
  })

  it('reads only a little of a large file', async () => {
    const moov = box('moov', box('mvhd', mvhd(julyCamp + QT_EPOCH, 600, 600)))
    const file = concat(box('ftyp', new Uint8Array(16)), box('mdat', new Uint8Array(3_000_000)), moov)
    let read = 0
    const meta = await readMp4Meta(async (offset, length) => {
      read += Math.min(length, file.length - offset)
      return file.slice(offset, offset + length)
    }, file.length)
    expect(meta.duration).toBe(1)
    expect(read).toBeLessThan(1000)
  })

  it('a 64-bit box size (large mdat) is followed correctly', async () => {
    const big = new Uint8Array(16 + 100)
    const v = new DataView(big.buffer)
    v.setUint32(0, 1)
    big.set([...'mdat'].map(c => c.codePointAt(0)!), 4)
    v.setBigUint64(8, BigInt(big.length))
    const file = concat(box('ftyp', new Uint8Array(8)), big, box('moov', box('mvhd', mvhd(julyCamp + QT_EPOCH, 10, 50))))
    expect((await readMp4Meta(reader(file), file.length)).duration).toBe(5)
  })

  it('anything else gives no data instead of an error', async () => {
    expect(await videoMeta(new Blob([new Uint8Array([1, 2, 3])]))).toEqual({ takenAt: null, duration: null })
    const noMvhd = concat(box('ftyp', new Uint8Array(8)), box('moov', box('trak', new Uint8Array(8))))
    expect(await videoMeta(new Blob([noMvhd]))).toEqual({ takenAt: null, duration: null })
    const broken = concat(box('ftyp', new Uint8Array(8)), new Uint8Array([0, 0, 0, 3, 0x6D, 0x6F, 0x6F, 0x76]))
    expect(await videoMeta(new Blob([broken]))).toEqual({ takenAt: null, duration: null })
  })
})

describe('video files', () => {
  it('knows the types the bucket takes, by type or by name', () => {
    expect(videoType({ type: 'video/mp4', name: 'a.MP4' })).toEqual({ ext: 'mp4', mime: 'video/mp4' })
    expect(videoType({ type: 'video/quicktime', name: 'IMG_0001.MOV' })).toEqual({ ext: 'mov', mime: 'video/quicktime' })
    expect(videoType({ type: '', name: 'clip.mov' })).toEqual({ ext: 'mov', mime: 'video/quicktime' })
    expect(videoType({ type: 'video/x-m4v', name: 'clip.m4v' })).toEqual({ ext: 'mp4', mime: 'video/mp4' })
    expect(videoType({ type: 'video/webm', name: 'clip.webm' })).toEqual({ ext: 'webm', mime: 'video/webm' })
    expect(videoType({ type: 'video/x-msvideo', name: 'clip.avi' })).toBeNull()
    expect(videoType({ type: 'image/jpeg', name: 'foto.jpg' })).toBeNull()
  })

  it('tells videos from photos and finds their poster frame', () => {
    expect(isVideo({ kind: 'video', path: 'o/g/x.mov' })).toBe(true)
    expect(isVideo({ path: 'o/g/x.mp4' })).toBe(true)
    expect(isVideo({ kind: 'photo', path: 'o/g/x.jpg' })).toBe(false)
    expect(picturePath({ kind: 'video', path: 'o/g/x.mov' })).toBe('o/g/x-md.jpg')
    expect(picturePath({ kind: 'photo', path: 'o/g/x.jpg' })).toBe('o/g/x.jpg')
    expect(variantPath('o/g/x.webm', 'thumb')).toBe('o/g/x-thumb.jpg')
    expect(variantPath('o/a/x.jpg', 'sm')).toBe('o/a/x-sm.jpg')
  })

  it('formats lengths', () => {
    expect(formatDuration(7.4)).toBe('0:07')
    expect(formatDuration(65)).toBe('1:05')
    expect(formatDuration(3909)).toBe('1:05:09')
    expect(formatDuration(null)).toBe('')
    expect(formatDuration(Number.NaN)).toBe('')
  })
})
