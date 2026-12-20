// Short-lived signed links for files of the "gallery" bucket, for pages without login.
import { HttpError } from './errors.js'

const LIFETIME = 3600

export function createSigner ({ storageUrl, serviceKey, publicUrl }) {
  return async function sign (paths) {
    if (paths.length === 0) {
      return {}
    }
    const res = await fetch(`${storageUrl}/object/sign/gallery`, {
      method: 'POST',
      headers: { 'authorization': `Bearer ${serviceKey}`, 'apikey': serviceKey, 'content-type': 'application/json' },
      body: JSON.stringify({ expiresIn: LIFETIME, paths }),
    })
    if (!res.ok) {
      throw new HttpError(502, 'Die Fotos konnten nicht geladen werden.')
    }
    return Object.fromEntries((await res.json()).filter(r => r.signedURL).map(r => [r.path, `${publicUrl}/storage/v1${r.signedURL}`]))
  }
}
