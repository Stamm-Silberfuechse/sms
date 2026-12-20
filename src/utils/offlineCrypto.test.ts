import { describe, expect, it } from 'vitest'
import { decryptJson, deriveKey, encryptJson, fromBase64Url, toBase64Url } from './offlineCrypto'

const secret = crypto.getRandomValues(new Uint8Array(32))

describe('offline encryption', () => {
  it('round-trips a bundle with the key from the passkey', async () => {
    const key = await deriveKey(secret, 'b1', 'bundle')
    const sealed = await encryptJson(key, { name: 'Kim', allergies: 'Nüsse' }, 'b1')
    expect(new TextDecoder().decode(sealed.data)).not.toContain('Nüsse')
    expect(await decryptJson(key, sealed, 'b1')).toEqual({ name: 'Kim', allergies: 'Nüsse' })
  })

  it('opens nothing with another passkey, another bundle or another purpose', async () => {
    const sealed = await encryptJson(await deriveKey(secret, 'b1', 'bundle'), { x: 1 }, 'b1')
    const otherSecret = crypto.getRandomValues(new Uint8Array(32))
    await expect(decryptJson(await deriveKey(otherSecret, 'b1', 'bundle'), sealed, 'b1')).rejects.toThrow()
    await expect(decryptJson(await deriveKey(secret, 'b2', 'bundle'), sealed, 'b1')).rejects.toThrow()
    await expect(decryptJson(await deriveKey(secret, 'b1', 'outbox'), sealed, 'b1')).rejects.toThrow()
    // the right key, but the record moved to another bundle
    await expect(decryptJson(await deriveKey(secret, 'b1', 'bundle'), sealed, 'b2')).rejects.toThrow()
  })

  it('notices a changed record', async () => {
    const key = await deriveKey(secret, 'b1', 'bundle')
    const sealed = await encryptJson(key, { x: 1 }, 'b1')
    const data = new Uint8Array(sealed.data.slice(0))
    data[0]! ^= 1
    await expect(decryptJson(key, { iv: sealed.iv, data: data.buffer }, 'b1')).rejects.toThrow()
  })

  it('keeps the key in the browser', async () => {
    const key = await deriveKey(secret, 'b1', 'bundle')
    expect(key.extractable).toBe(false)
    await expect(crypto.subtle.exportKey('raw', key)).rejects.toThrow()
  })

  it('writes credential ids as base64url', () => {
    const bytes = new Uint8Array([251, 255, 0, 1, 2])
    expect(toBase64Url(bytes)).toBe('-_8AAQI')
    expect([...fromBase64Url('-_8AAQI')]).toEqual([...bytes])
  })
})
