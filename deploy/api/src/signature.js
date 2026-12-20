// The signature of a registration (#143): a PNG drawn on a white field. It is checked here, not trusted: really a PNG of a sensible size,
// with real strokes on it (not an empty field), small enough. Stored encrypted (vault.js, context "<org>|signature|<submission>").
import sharp from 'sharp'
import { HttpError } from './errors.js'

/** the wording of the consent the signature belongs to; changes when the text on the registration page changes */
export const CONSENT_VERSION = '2026-10'

const MAX_BYTES = 200 * 1024
const MIN_INK = 150
const DATA_URL = /^data:image\/png;base64,([A-Za-z0-9+/]+={0,2})$/

/** the PNG bytes of a signature data URL, or an HttpError that says what is wrong */
export async function checkSignature (dataUrl) {
  const bad = message => new HttpError(400, message)
  const m = DATA_URL.exec(typeof dataUrl === 'string' ? dataUrl : '')
  if (!m) {
    throw bad('Bitte unterschreibe die Anmeldung.')
  }
  const png = Buffer.from(m[1], 'base64')
  if (png.length === 0 || png.length > MAX_BYTES) {
    throw bad('Die Unterschrift ist ungültig. Bitte unterschreibe noch einmal.')
  }
  let width
  let height
  let pixels
  try {
    const image = sharp(png, { limitInputPixels: 4_000_000 })
    const meta = await image.metadata()
    if (meta.format !== 'png') {
      throw new Error('not a png')
    }
    ;({ width, height } = meta)
    pixels = await image.flatten({ background: '#ffffff' }).greyscale().raw().toBuffer()
  } catch {
    throw bad('Die Unterschrift ist ungültig. Bitte unterschreibe noch einmal.')
  }
  if (width < 200 || width > 1600 || height < 80 || height > 800) {
    throw bad('Die Unterschrift ist ungültig. Bitte unterschreibe noch einmal.')
  }
  let ink = 0
  for (const v of pixels) {
    if (v < 128) {
      ink++
    }
  }
  if (ink < MIN_INK) {
    throw bad('Bitte unterschreibe die Anmeldung.')
  }
  if (ink > pixels.length * 0.6) {
    throw bad('Die Unterschrift ist ungültig. Bitte unterschreibe noch einmal.')
  }
  return png
}
