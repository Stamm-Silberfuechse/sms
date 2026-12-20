// Encryption of the Fahrtenmappe on the device (#284). The secret comes from the passkey (WebAuthn PRF: the authenticator
// computes it from a key that never leaves it, only after fingerprint/face/PIN of the device); from it, HKDF-SHA-256 derives
// one AES-256-GCM key per bundle and purpose. The keys are not extractable and live only in memory while unlocked; the
// server never sees them. The bundle id is bound in as additional data, so records can't be swapped between bundles.

/** the input for the passkey's PRF: the same for every bundle (the bundle id goes into the HKDF salt) */
export const PRF_INPUT = new TextEncoder().encode('sms-offline-v1')

export type Purpose = 'bundle' | 'outbox'

export interface Sealed {
  iv: Uint8Array
  data: ArrayBuffer
}

const utf8 = (text: string) => new TextEncoder().encode(text)

/** the AES-GCM key of one bundle (and purpose) from the passkey's PRF output */
export async function deriveKey (secret: BufferSource, bundleId: string, purpose: Purpose): Promise<CryptoKey> {
  const base = await crypto.subtle.importKey('raw', secret, 'HKDF', false, ['deriveKey'])
  return crypto.subtle.deriveKey(
    { name: 'HKDF', hash: 'SHA-256', salt: utf8(bundleId), info: utf8(`sms-offline/${purpose}`) },
    base,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  )
}

export async function encryptJson (key: CryptoKey, value: unknown, bundleId: string): Promise<Sealed> {
  const iv = crypto.getRandomValues(new Uint8Array(12))
  const data = await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: utf8(bundleId) }, key, utf8(JSON.stringify(value)))
  return { iv, data }
}

/** throws when the key is wrong or the record was changed */
export async function decryptJson<T> (key: CryptoKey, sealed: Sealed, bundleId: string): Promise<T> {
  const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: sealed.iv as Uint8Array<ArrayBuffer>, additionalData: utf8(bundleId) }, key, sealed.data)
  return JSON.parse(new TextDecoder().decode(plain)) as T
}

export function toBase64Url (bytes: ArrayBuffer | Uint8Array): string {
  const array = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes)
  let text = ''
  for (const b of array) {
    text += String.fromCodePoint(b)
  }
  return btoa(text).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '')
}

export function fromBase64Url (text: string): Uint8Array<ArrayBuffer> {
  const plain = atob(text.replaceAll('-', '+').replaceAll('_', '/'))
  return Uint8Array.from(plain, c => c.codePointAt(0)!)
}
