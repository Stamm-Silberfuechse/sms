import { describe, expect, it } from 'vitest'
import { cameraName, parseExifDate, photoMeta, runQueue } from './images'

// a tiny JPEG: SOI, APP1 with EXIF (IFD0 -> Exif IFD -> DateTimeOriginal), EOI
function jpegWithExif (date: string, littleEndian = true) {
  const tiff = new DataView(new ArrayBuffer(64))
  const u16 = (o: number, v: number) => tiff.setUint16(o, v, littleEndian)
  const u32 = (o: number, v: number) => tiff.setUint32(o, v, littleEndian)
  tiff.setUint16(0, littleEndian ? 0x49_49 : 0x4D_4D)
  // [bytes, offset, value]: header, IFD0 (one entry: ExifIFD pointer), Exif IFD (one entry: DateTimeOriginal)
  const fields = [
    [2, 2, 42], [4, 4, 8],
    [2, 8, 1], [2, 10, 0x87_69], [2, 12, 4], [4, 14, 1], [4, 18, 26], [4, 22, 0],
    [2, 26, 1], [2, 28, 0x90_03], [2, 30, 2], [4, 32, 20], [4, 36, 44], [4, 40, 0],
  ] as const
  for (const [bytes, offset, value] of fields) {
    if (bytes === 2) {
      u16(offset, value)
    } else {
      u32(offset, value)
    }
  }
  for (let i = 0; i < 19; i++) {
    tiff.setUint8(44 + i, date.codePointAt(i)!)
  }
  const body = new Uint8Array([...new TextEncoder().encode('Exif\0\0'), ...new Uint8Array(tiff.buffer)])
  return new Blob([new Uint8Array([0xFF, 0xD8, 0xFF, 0xE1, (body.length + 2) >> 8, (body.length + 2) & 0xFF]), body, new Uint8Array([0xFF, 0xD9])])
}

const file = (blob: Blob, name = 'a.jpg', lastModified = Date.UTC(2020, 0, 2)) => new File([blob], name, { type: 'image/jpeg', lastModified })

describe('photoMeta', () => {
  it('reads DateTimeOriginal (little endian)', async () => {
    const meta = await photoMeta(file(jpegWithExif('2025:06:07 10:11:12')))
    expect(meta.source).toBe('exif')
    expect(meta.takenAt?.getFullYear()).toBe(2025)
    expect(meta.takenAt?.getMonth()).toBe(5)
    expect(meta.takenAt?.getHours()).toBe(10)
  })

  it('reads big endian files too', async () => {
    expect((await photoMeta(file(jpegWithExif('2024:12:24 18:00:00', false)))).takenAt?.getDate()).toBe(24)
  })

  it('falls back to the file date without EXIF or for no image', async () => {
    for (const blob of [new Blob([new Uint8Array([0xFF, 0xD8, 0xFF, 0xD9])]), new Blob(['not an image'])]) {
      const meta = await photoMeta(file(blob))
      expect(meta.source).toBe('file')
      expect(meta.takenAt?.getTime()).toBe(Date.UTC(2020, 0, 2))
    }
  })
})

describe('parseExifDate', () => {
  it('uses the offset the camera wrote', () => {
    expect(parseExifDate('2025:06:07 10:11:12', '+02:00')?.toISOString()).toBe('2025-06-07T08:11:12.000Z')
    expect(parseExifDate('2025:06:07 10:11:12', '-05:30')?.toISOString()).toBe('2025-06-07T15:41:12.000Z')
  })
  it('takes local time without an offset and rejects rubbish', () => {
    expect(parseExifDate('2025:06:07 10:11:12')?.getHours()).toBe(10)
    expect(parseExifDate('gestern')).toBeNull()
    expect(parseExifDate(undefined)).toBeNull()
  })
})

describe('cameraName', () => {
  it('does not repeat the make', () => {
    expect(cameraName('Apple', 'iPhone 14')).toBe('Apple iPhone 14')
    expect(cameraName('Canon', 'Canon EOS 90D')).toBe('Canon EOS 90D')
    expect(cameraName('', 'Pixel 8')).toBe('Pixel 8')
    expect(cameraName('Sony', undefined)).toBe('Sony')
    expect(cameraName(undefined, undefined)).toBe('')
  })
})

describe('runQueue', () => {
  it('runs everything with limited parallelism and collects errors', async () => {
    let running = 0
    let max = 0
    const progress: number[] = []
    const errors = await runQueue([1, 2, 3, 4, 5, 6], async n => {
      running++
      max = Math.max(max, running)
      await new Promise(r => setTimeout(r, 5))
      running--
      if (n === 4) {
        throw new Error('nope')
      }
    }, done => progress.push(done), 2)
    expect(max).toBe(2)
    expect(progress.at(-1)).toBe(6)
    expect(errors).toHaveLength(1)
  })
})
