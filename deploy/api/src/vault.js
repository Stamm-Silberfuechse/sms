// Encryption of health and bank data (and everything else the database must not hold in clear text): AES-256-GCM per
// value with a key from sms-api's environment (DATA_KEY), which the database never sees. The value is JSON, so types survive.
//
// Format v2 (#12, current): "enc:v2:<key id>:<base64 of iv | tag | ciphertext>". The key is derived from DATA_KEY with HKDF-SHA256
// per purpose (section) and organization, and the authenticated data binds the value to organization, section, field and the
// row it belongs to (e.g. "person:<id>"), so a value can't be moved to another field, organization or person unnoticed.
// Format v1 (before #12): "enc:v1:…", one SHA-256 key for everything, bound to organization, section and field only. Still
// readable; `sms-admin.py seal` moves every value to v2.
// DATA_KEY_OLD (comma-separated) keeps older keys readable until `sms-admin.py seal` re-encrypted everything.
import { createCipheriv, createDecipheriv, createHash, hkdfSync, randomBytes } from 'node:crypto'

const PREFIX = 'enc:v2:'
const FILE_MAGIC = 'SMSF2'
const FILE_MAGIC_V1 = 'SMSF1'
const PATTERN = /^enc:(v1|v2):([0-9a-f]{8}):([A-Za-z0-9+/=]+)$/
const IV = 12
const TAG = 16

export class VaultError extends Error {}

/** the master key of one DATA_KEY: its id, the v1 key, and HKDF for v2 */
function master (secret) {
  const v1 = createHash('sha256').update(`sms-data:${secret}`).digest()
  const id = createHash('sha256').update(v1).digest('hex').slice(0, 8)
  const keys = new Map()
  return {
    id,
    v1,
    /** v2: one key per purpose (section) and organization */
    v2 (ctx) {
      const info = `sms-data/v2|${ctx.purpose}|${ctx.org}`
      if (!keys.has(info)) {
        keys.set(info, Buffer.from(hkdfSync('sha256', Buffer.from(String(secret)), Buffer.from('sms-data'), Buffer.from(info), 32)))
      }
      return keys.get(info)
    },
  }
}

/**
 * Where a value belongs. v2 binds organization, section, field and the row (e.g. "person:<id>", "registration:<id>"); v1 was
 * "<org>|<section>|<field>". Values whose field already is the row's id (SEPA runs, signatures, files) need no row.
 */
export function context (org, section, field, row = '') {
  return { org: String(org), purpose: String(section), v1: `${org}|${section}|${field}`, v2: `sms/v2|${org}|${section}|${field}|${row}` }
}

/** a context given as a plain string (older callers, tests): the same string for both versions */
function asContext (ctx) {
  if (ctx && typeof ctx === 'object') {
    return ctx
  }
  const s = String(ctx)
  const [org = '', purpose = ''] = s.split('|')
  return { org, purpose, v1: s, v2: s }
}

/** true for a stored ciphertext (or an empty value) */
export function isSealed (value) {
  return value === null || value === undefined || value === '' || (typeof value === 'string' && PATTERN.test(value))
}

function gcmOpen (key, raw, aad) {
  if (raw.length < IV + TAG) {
    throw new VaultError('cannot be decrypted')
  }
  try {
    const decipher = createDecipheriv('aes-256-gcm', key, raw.subarray(0, IV), { authTagLength: TAG })
    decipher.setAAD(Buffer.from(aad))
    decipher.setAuthTag(raw.subarray(IV, IV + TAG))
    return Buffer.concat([decipher.update(raw.subarray(IV + TAG)), decipher.final()])
  } catch {
    throw new VaultError('cannot be decrypted')
  }
}

function gcmSeal (key, bytes, aad) {
  const iv = randomBytes(IV)
  const cipher = createCipheriv('aes-256-gcm', key, iv, { authTagLength: TAG })
  cipher.setAAD(Buffer.from(aad))
  const data = Buffer.concat([cipher.update(bytes), cipher.final()])
  return Buffer.concat([iv, cipher.getAuthTag(), data])
}

export function createVault ({ key, oldKeys = '' } = {}) {
  const current = key ? master(String(key)) : null
  const keys = new Map()
  for (const k of [String(key ?? ''), ...String(oldKeys).split(',')].map(s => s.trim()).filter(Boolean)) {
    const m = master(k)
    keys.set(m.id, m)
  }

  function need () {
    if (!current) {
      throw new VaultError('DATA_KEY is missing')
    }
    return current
  }

  function known (id) {
    const m = keys.get(id)
    if (!m) {
      throw new VaultError(`unknown key ${id}`)
    }
    return m
  }

  return {
    configured: Boolean(current),
    keyId: current?.id ?? null,

    /** the value (any JSON) encrypted for this context (see context()) */
    seal (value, ctx) {
      const c = asContext(ctx)
      const m = need()
      return `${PREFIX}${m.id}:${gcmSeal(m.v2(c), Buffer.from(JSON.stringify(value), 'utf8'), c.v2).toString('base64')}`
    },

    /** the value; throws VaultError when it can't be read (unknown key, other context, tampered, not encrypted) */
    open (stored, ctx) {
      const match = PATTERN.exec(stored ?? '')
      if (!match) {
        throw new VaultError('not encrypted')
      }
      const c = asContext(ctx)
      const m = known(match[2])
      const raw = Buffer.from(match[3], 'base64')
      const bytes = match[1] === 'v2' ? gcmOpen(m.v2(c), raw, c.v2) : gcmOpen(m.v1, raw, c.v1)
      try {
        return JSON.parse(bytes.toString('utf8'))
      } catch {
        throw new VaultError('cannot be decrypted')
      }
    },

    /**
     * files: bytes encrypted for this context as "SMSF2" | key id | iv | tag | ciphertext (v1 files: "SMSF1", still readable);
     * the context is authenticated, so a file can't be swapped for another one unnoticed
     */
    sealBytes (bytes, ctx) {
      const c = asContext(ctx)
      const m = need()
      return Buffer.concat([Buffer.from(FILE_MAGIC), Buffer.from(m.id), gcmSeal(m.v2(c), bytes, c.v2)])
    },

    openBytes (stored, ctx) {
      const raw = Buffer.from(stored)
      const magic = raw.subarray(0, FILE_MAGIC.length).toString()
      if (raw.length < FILE_MAGIC.length + 8 + IV + TAG || (magic !== FILE_MAGIC && magic !== FILE_MAGIC_V1)) {
        throw new VaultError('not encrypted')
      }
      const c = asContext(ctx)
      const head = FILE_MAGIC.length
      const m = known(raw.subarray(head, head + 8).toString())
      const body = raw.subarray(head + 8)
      return magic === FILE_MAGIC ? gcmOpen(m.v2(c), body, c.v2) : gcmOpen(m.v1, body, c.v1)
    },

    /** whether a stored file needs re-encrypting: an older key or the old format */
    isStaleBytes (stored) {
      const raw = Buffer.from(stored)
      const magic = raw.subarray(0, FILE_MAGIC.length).toString()
      const id = raw.subarray(FILE_MAGIC.length, FILE_MAGIC.length + 8).toString()
      return Boolean(current && (magic === FILE_MAGIC_V1 || (magic === FILE_MAGIC && id !== current.id)))
    },

    /** whether a stored value needs re-encrypting: an older key or the old format */
    isStale (stored) {
      const match = PATTERN.exec(stored ?? '')
      return Boolean(match && current && (match[1] !== 'v2' || match[2] !== current.id))
    },
  }
}

/** empty values aren't stored at all */
export function isBlank (value) {
  return value === null || value === undefined || value === '' || (Array.isArray(value) && value.length === 0)
}

/**
 * Seals an object of field values for storage (row: where it belongs, e.g. "person:<id>"). Values equal to what `previous`
 * (stored) holds keep their ciphertext, so nothing looks changed that wasn't; blank values are left out.
 */
export function sealObject (vault, values, { org, section, row = '', previous = {} }) {
  const out = {}
  for (const [field, value] of Object.entries(values)) {
    if (isBlank(value)) {
      continue
    }
    const ctx = context(org, section, field, row)
    const old = previous[field]
    if (old && !vault.isStale(old)) {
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
export function openObject (vault, stored, { org, section, row = '' }) {
  const values = {}
  const unreadable = []
  for (const [field, value] of Object.entries(stored ?? {})) {
    try {
      values[field] = vault.open(value, context(org, section, field, row))
    } catch {
      unreadable.push(field)
    }
  }
  return { values, unreadable }
}

/** one stored value: clear text gets encrypted, a value under an older key or format re-encrypted, a current one stays */
function reseal (vault, value, ctx) {
  if (typeof value === 'string' && PATTERN.test(value)) {
    return vault.isStale(value) ? vault.seal(vault.open(value, ctx), ctx) : value
  }
  return vault.seal(value, ctx)
}

function resealObject (vault, data, org, section, row) {
  const out = {}
  for (const [field, value] of Object.entries(data ?? {})) {
    if (!isBlank(value)) {
      out[field] = reseal(vault, value, context(org, section, field, row))
    }
  }
  return out
}

/** where the encrypted parts of a registration belong (bound to the registration's row) */
export const registrationRow = id => `registration:${id}`
/** where a person's health and bank data belong */
export const personRow = id => `person:${id}`

/**
 * Rows of the tables with encrypted columns, as `sms-admin.py seal` reads them, made fit to store: clear text encrypted,
 * values under an older key or format re-encrypted (rotation, v1 → v2). Throws when a value can't be read with any known key.
 */
export function sealRows (vault, { person_details = [], event_registrations = [], sepa_runs = [], registration_signatures = [] }) {
  return {
    registration_signatures: registration_signatures.map(r => ({
      ...r, image: reseal(vault, r.image, context(r.organization_id, 'signature', r.submission_id)),
    })),
    person_details: person_details.map(r => ({ ...r, data: resealObject(vault, r.data, r.organization_id, r.section, personRow(r.person_id)) })),
    event_registrations: event_registrations.map(r => ({
      ...r,
      diet: isBlank(r.diet) ? '' : reseal(vault, r.diet, context(r.organization_id, 'health', 'diet', registrationRow(r.id))),
      allergies: isBlank(r.allergies) ? '' : reseal(vault, r.allergies, context(r.organization_id, 'health', 'allergies', registrationRow(r.id))),
      answers: resealObject(vault, r.answers, r.organization_id, 'answers', registrationRow(r.id)),
    })),
    sepa_runs: sepa_runs.map(r => ({ ...r, xml: reseal(vault, r.xml, context(r.organization_id, 'sepa', r.id)) })),
  }
}
