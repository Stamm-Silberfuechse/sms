// Checks a registration form before it's stored. Pure functions (unit-tested in test/registration.test.js).
import { HttpError } from './errors.js'

export const MAX_PARTICIPANTS = 10
const EMAIL = /^[^@\s]+@[^\s@][^\s.@]*\.[^\s@]+$/
const DATE = /^\d{4}-\d{2}-\d{2}$/
const FIELD_TYPES = new Set(['text', 'textarea', 'number', 'boolean', 'select', 'date'])

const text = (v, max = 200) => (typeof v === 'string' ? v.trim() : '').slice(0, max)

/** the event's own fields, cleaned (unknown types become text) */
export function eventFields (raw) {
  return (Array.isArray(raw) ? raw : [])
    .filter(f => f && typeof f.key === 'string' && typeof f.label === 'string')
    .map(f => ({
      key: f.key,
      label: f.label,
      type: FIELD_TYPES.has(f.type) ? f.type : 'text',
      options: Array.isArray(f.options) ? f.options.map(String) : [],
      required: !!f.required,
    }))
}

/** why the event takes no registrations (any more), or null */
export function closedReason (event, now = new Date()) {
  if (!event.registration) {
    return 'Für diesen Termin gibt es keine Anmeldung (mehr).'
  }
  if (new Date(event.starts_at) <= now) {
    return 'Der Termin hat schon begonnen.'
  }
  if (event.registration_state === 'closed') {
    return 'Die Anmeldung ist geschlossen.'
  }
  // opened by hand: the deadline no longer counts
  if (event.registration_state !== 'open' && event.registration_deadline && new Date(event.registration_deadline) <= now) {
    return 'Der Anmeldeschluss ist vorbei.'
  }
  return null
}

function answer (field, value, who) {
  const missing = value === undefined || value === null || value === '' || (field.type === 'boolean' && value !== true && field.required)
  if (missing) {
    if (field.required) {
      throw new HttpError(400, `${who}: „${field.label}“ fehlt.`)
    }
    return field.type === 'boolean' ? false : null
  }
  switch (field.type) {
    case 'boolean': {
      return value === true
    }
    case 'number': {
      const n = Number(value)
      if (!Number.isFinite(n)) {
        throw new HttpError(400, `${who}: „${field.label}“ muss eine Zahl sein.`)
      }
      return n
    }
    case 'select': {
      if (!field.options.includes(String(value))) {
        throw new HttpError(400, `${who}: „${field.label}“ hat keinen gültigen Wert.`)
      }
      return String(value)
    }
    case 'date': {
      if (!DATE.test(String(value))) {
        throw new HttpError(400, `${who}: „${field.label}“ ist kein Datum.`)
      }
      return String(value)
    }
    default: {
      return text(value, field.type === 'textarea' ? 2000 : 300)
    }
  }
}

/**
 * body -> { contact, comment, participants } or HttpError(400).
 * fields: the event's own fields; dietOptions: allowed values for the diet (empty = free text)
 */
export function validateSubmission (body, { fields, dietOptions = [] }) {
  if (!body || typeof body !== 'object') {
    throw new HttpError(400, 'Ungültige Anfrage.')
  }
  const contact = {
    name: text(body.contact?.name), email: text(body.contact?.email).toLowerCase(), phone: text(body.contact?.phone, 50),
  }
  if (!contact.name) {
    throw new HttpError(400, 'Bitte gib deinen Namen an.')
  }
  if (!EMAIL.test(contact.email)) {
    throw new HttpError(400, 'Bitte gib eine gültige E-Mail-Adresse an.')
  }
  if (body.consent !== true) {
    throw new HttpError(400, 'Bitte stimme der Speicherung der Angaben zu.')
  }
  const list = Array.isArray(body.participants) ? body.participants : []
  if (list.length === 0) {
    throw new HttpError(400, 'Bitte melde mindestens eine Person an.')
  }
  if (list.length > MAX_PARTICIPANTS) {
    throw new HttpError(400, `Höchstens ${MAX_PARTICIPANTS} Personen auf einmal.`)
  }
  const participants = list.map((p, i) => {
    const first_name = text(p?.first_name, 100)
    const last_name = text(p?.last_name, 100)
    const who = first_name || `Person ${i + 1}`
    if (!first_name || !last_name) {
      throw new HttpError(400, `${who}: Bitte Vor- und Nachnamen angeben.`)
    }
    const birthday = p.birthday ? String(p.birthday) : null
    if (birthday && (!DATE.test(birthday) || Number.isNaN(Date.parse(birthday)))) {
      throw new HttpError(400, `${who}: Das Geburtsdatum ist ungültig.`)
    }
    const diet = text(p.diet, 100)
    if (diet && dietOptions.length > 0 && !dietOptions.includes(diet)) {
      throw new HttpError(400, `${who}: Diese Ernährung gibt es nicht zur Auswahl.`)
    }
    const answers = {}
    for (const f of fields) {
      answers[f.key] = answer(f, p.answers?.[f.key], who)
    }
    return {
      person_id: typeof p.person_id === 'string' && p.person_id ? p.person_id : null,
      first_name, last_name, birthday, diet, allergies: text(p.allergies, 1000), answers,
    }
  })
  const keys = participants.map(p => `${p.first_name}|${p.last_name}|${p.birthday}`.toLowerCase())
  if (new Set(keys).size !== keys.length) {
    throw new HttpError(400, 'Eine Person steht doppelt in der Anmeldung.')
  }
  return { contact, comment: text(body.comment, 2000), participants }
}

export const formatEuro = amount => new Intl.NumberFormat('de-DE', { style: 'currency', currency: 'EUR' }).format(amount)
