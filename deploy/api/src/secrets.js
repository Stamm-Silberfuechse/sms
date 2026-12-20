// Secrets the app stores (an organization's SMTP password): AES-256-GCM with a key derived from SETTINGS_KEY.
// Stored as "v1:<base64 of iv | tag | ciphertext>"; they never leave sms-api in clear text.
import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto'

export function createSecrets (key) {
  const k = key ? createHash('sha256').update(String(key)).digest() : null
  return {
    configured: Boolean(k),
    encrypt (text) {
      if (!k) {
        throw new Error('SETTINGS_KEY is missing')
      }
      const iv = randomBytes(12)
      const cipher = createCipheriv('aes-256-gcm', k, iv)
      const data = Buffer.concat([cipher.update(String(text), 'utf8'), cipher.final()])
      return `v1:${Buffer.concat([iv, cipher.getAuthTag(), data]).toString('base64')}`
    },
    /** the clear text, or null when it can't be read (no key, another key, tampered) */
    decrypt (stored) {
      if (!k || !stored?.startsWith('v1:')) {
        return null
      }
      try {
        const raw = Buffer.from(stored.slice(3), 'base64')
        const decipher = createDecipheriv('aes-256-gcm', k, raw.subarray(0, 12))
        decipher.setAuthTag(raw.subarray(12, 28))
        return Buffer.concat([decipher.update(raw.subarray(28)), decipher.final()]).toString('utf8')
      } catch {
        return null
      }
    },
  }
}
