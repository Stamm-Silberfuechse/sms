// Encryption of health and bank data (and everything else the database must not hold in clear text): AES-256-GCM per
// value with a key from sms-api's environment (DATA_KEY), which the database never sees. Stored as
// "enc:v1:<key id>:<base64 of iv | tag | ciphertext>"; the value is JSON, so types survive. The context (organization,
// section, field) is authenticated with it, so a value can't be moved to another field or organization unnoticed.
// DATA_KEY_OLD (comma-separated) keeps older keys readable until `sms-admin.py seal` re-encrypted everything.
import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto'

const PREFIX = 'enc:v1:'
const FILE_MAGIC = 'SMSF1'
const PATTERN = /^enc:v1:([0-9a-f]{8}):([A-Za-z0-9+/=]+)$/

export class VaultError extends Error {}

function derive (secret) {
  const key = createHash('sha256').update(`sms-data:${secret}`).digest()
  const id = createHash('sha256').update(key).digest('hex').slice(0, 8)
  return { key, id }
}

/** true for a stored ciphertext (or an empty value) */
export function isSealed (value) {
  return value === null || value === undefined || value === '' || (typeof value === 'string' && PATTERN.test(value))
}

export function createVault ({ key, oldKeys = '' } = {}) {
  const current = key ? derive(String(key)) : null
  const keys = new Map()
  for (const k of [String(key ?? ''), ...String(oldKeys).split(',')].map(s => s.trim()).filter(Boolean)) {
    const d = derive(k)
    keys.set(d.id, d.key)
  }

  function need () {
    if (!current) {
      throw new VaultError('DATA_KEY is missing')
    }
    return current
  }

  return {
    configured: Boolean(current),
    keyId: current?.id ?? null,

    /** the value (any JSON) encrypted for this context, e.g. "<org>|health|allergies" */
    seal (value, context) {
      const { key: k, id } = need()
      const iv = randomBytes(12)
      const cipher = createCipheriv('aes-256-gcm', k, iv)
      cipher.setAAD(Buffer.from(String(context)))
      const data = Buffer.concat([cipher.update(JSON.stringify(value), 'utf8'), cipher.final()])
      return `${PREFIX}${id}:${Buffer.concat([iv, cipher.getAuthTag(), data]).toString('base64')}`
    },

    /** the value; throws VaultError when it can't be read (unknown key, other context, tampered, not encrypted) */
    open (stored, context) {
      const m = PATTERN.exec(stored ?? '')
      if (!m) {
        throw new VaultError('not encrypted')
      }
      const k = keys.get(m[1])
      if (!k) {
        throw new VaultError(`unknown key ${m[1]}`)
      }
      try {
        const raw = Buffer.from(m[2], 'base64')
        const decipher = createDecipheriv('aes-256-gcm', k, raw.subarray(0, 12))
        decipher.setAAD(Buffer.from(String(context)))
        decipher.setAuthTag(raw.subarray(12, 28))
        return JSON.parse(Buffer.concat([decipher.update(raw.subarray(28)), decipher.final()]).toString('utf8'))
      } catch {
        throw new VaultError('cannot be decrypted')
      }
    },

    /**
     * files: bytes encrypted for this context (e.g. "<org>|documents|<file id>") as "SMSF1" | key id | iv | tag | ciphertext;
     * the context is authenticated, so a file can't be swapped for another one unnoticed
     */
    sealBytes (bytes, context) {
      const { key: k, id } = need()
      const iv = randomBytes(12)
      const cipher = createCipheriv('aes-256-gcm', k, iv)
      cipher.setAAD(Buffer.from(String(context)))
      const data = Buffer.concat([cipher.update(bytes), cipher.final()])
      return Buffer.concat([Buffer.from(FILE_MAGIC), Buffer.from(id), iv, cipher.getAuthTag(), data])
    },

    openBytes (stored, context) {
      const raw = Buffer.from(stored)
      if (raw.length < FILE_MAGIC.length + 8 + 28 || raw.subarray(0, FILE_MAGIC.length).toString() !== FILE_MAGIC) {
        throw new VaultError('not encrypted')
      }
      const head = FILE_MAGIC.length
      const k = keys.get(raw.subarray(head, head + 8).toString())
      if (!k) {
        throw new VaultError(`unknown key ${raw.subarray(head, head + 8)}`)
      }
      try {
        const iv = raw.subarray(head + 8, head + 20)
        const decipher = createDecipheriv('aes-256-gcm', k, iv)
        decipher.setAAD(Buffer.from(String(context)))
        decipher.setAuthTag(raw.subarray(head + 20, head + 36))
        return Buffer.concat([decipher.update(raw.subarray(head + 36)), decipher.final()])
      } catch {
        throw new VaultError('cannot be decrypted')
      }
    },

    /** whether a stored file was encrypted with an older key */
    isStaleBytes (stored) {
      const raw = Buffer.from(stored)
      const id = raw.subarray(FILE_MAGIC.length, FILE_MAGIC.length + 8).toString()
      return Boolean(current && raw.subarray(0, FILE_MAGIC.length).toString() === FILE_MAGIC && id !== current.id)
    },

    /** whether a stored value was encrypted with an older key */
    isStale (stored) {
      const m = PATTERN.exec(stored ?? '')
      return Boolean(m && current && m[1] !== current.id)
    },
  }
}

/** context of a value: binds it to organization, section and field */
export const context = (org, section, field) => `${org}|${section}|${field}`

/** empty values aren't stored at all */
export function isBlank (value) {
  return value === null || value === undefined || value === '' || (Array.isArray(value) && value.length === 0)
}

/**
 * Seals an object of field values for storage. Values equal to what `previous` (stored) holds keep their ciphertext, so
 * nothing looks changed that wasn't; blank values are left out.
 */
export function sealObject (vault, values, { org, section, previous = {} }) {
  const out = {}
  for (const [field, value] of Object.entries(values)) {
    if (isBlank(value)) {
      continue
    }
    const ctx = context(org, section, field)
    const old = previous[field]
    if (old) {
      try {
        if (JSON.stringify(vault.open(old, ctx)) === JSON.stringify(value)) {
          out[field] = old
          continue
        }
      } catch {
        // unreadable: encrypt the new value
      }
    }
    out[field] = vault.seal(value, ctx)
  }
  return out
}

/** opens an object of sealed values; fields that can't be read are listed in `unreadable` */
export function openObject (vault, stored, { org, section }) {
  const values = {}
  const unreadable = []
  for (const [field, value] of Object.entries(stored ?? {})) {
    try {
      values[field] = vault.open(value, context(org, section, field))
    } catch {
      unreadable.push(field)
    }
  }
  return { values, unreadable }
}

/** one stored value: clear text gets encrypted, a value under an older key re-encrypted, a current one stays */
function reseal (vault, value, ctx) {
  if (typeof value === 'string' && value.startsWith('enc:v1:')) {
    return vault.isStale(value) ? vault.seal(vault.open(value, ctx), ctx) : value
  }
  return vault.seal(value, ctx)
}

function resealObject (vault, data, org, section) {
  const out = {}
  for (const [field, value] of Object.entries(data ?? {})) {
    if (!isBlank(value)) {
      out[field] = reseal(vault, value, context(org, section, field))
    }
  }
  return out
}

/**
 * Rows of the tables with encrypted columns, as `sms-admin.py seal` reads them, made fit to store: clear text encrypted,
 * values under an older key re-encrypted (rotation). Throws when a value can't be read with any known key.
 */
export function sealRows (vault, { person_details = [], event_registrations = [], sepa_runs = [], registration_signatures = [] }) {
  return {
    registration_signatures: registration_signatures.map(r => ({
      ...r, image: reseal(vault, r.image, context(r.organization_id, 'signature', r.submission_id)),
    })),
    person_details: person_details.map(r => ({ ...r, data: resealObject(vault, r.data, r.organization_id, r.section) })),
    event_registrations: event_registrations.map(r => ({
      ...r,
      diet: isBlank(r.diet) ? '' : reseal(vault, r.diet, context(r.organization_id, 'health', 'diet')),
      allergies: isBlank(r.allergies) ? '' : reseal(vault, r.allergies, context(r.organization_id, 'health', 'allergies')),
      answers: resealObject(vault, r.answers, r.organization_id, 'answers'),
    })),
    sepa_runs: sepa_runs.map(r => ({ ...r, xml: reseal(vault, r.xml, context(r.organization_id, 'sepa', r.id)) })),
  }
}
