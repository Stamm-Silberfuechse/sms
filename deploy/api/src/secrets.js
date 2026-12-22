// Secrets the app stores (an organization's SMTP password, the storage target's credentials): AES-256-GCM with a key derived
// from SETTINGS_KEY. Stored as "v2:<base64 of iv | tag | ciphertext>", bound to where it belongs (the authenticated data, e.g.
// "smtp|<org>"), so a secret can't be moved to another organization or purpose (#12). "v1:" values (before #12, no binding)
// stay readable and are written as v2 the next time they are saved. They never leave sms-api in clear text.
import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto'

const IV = 12
const TAG = 16

export function createSecrets (key) {
  const k = key ? createHash('sha256').update(String(key)).digest() : null
  return {
    configured: Boolean(k),
    /** the text encrypted for its place (aad, e.g. "smtp|<org>") */
    encrypt (text, aad = '') {
      if (!k) {
        throw new Error('SETTINGS_KEY is missing')
      }
      const iv = randomBytes(IV)
      const cipher = createCipheriv('aes-256-gcm', k, iv, { authTagLength: TAG })
      cipher.setAAD(Buffer.from(`sms-secret/v2|${aad}`))
      const data = Buffer.concat([cipher.update(String(text), 'utf8'), cipher.final()])
      return `v2:${Buffer.concat([iv, cipher.getAuthTag(), data]).toString('base64')}`
    },
    /** the clear text, or null when it can't be read (no key, another key, another place, tampered) */
    decrypt (stored, aad = '') {
      const version = stored?.slice(0, 3)
      if (!k || (version !== 'v1:' && version !== 'v2:')) {
        return null
      }
      try {
        const raw = Buffer.from(stored.slice(3), 'base64')
        if (raw.length < IV + TAG) {
          return null
        }
        const decipher = createDecipheriv('aes-256-gcm', k, raw.subarray(0, IV), { authTagLength: TAG })
        if (version === 'v2:') {
          decipher.setAAD(Buffer.from(`sms-secret/v2|${aad}`))
        }
        decipher.setAuthTag(raw.subarray(IV, IV + TAG))
        return Buffer.concat([decipher.update(raw.subarray(IV + TAG)), decipher.final()]).toString('utf8')
      } catch {
        return null
      }
    },
  }
}

/** where an organization's SMTP password belongs */
export const smtpPlace = org => `smtp|${org}`
/** where the storage target's credentials belong (one per installation) */
export const STORAGE_PLACE = 'storage-target'
