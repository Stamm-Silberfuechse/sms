import assert from 'node:assert/strict'
import { test } from 'node:test'
import { closedReason, eventFields, validateSubmission } from '../src/registration.js'

const fields = eventFields([
  { key: 'bus', label: 'Fährt mit dem Bus', type: 'boolean' },
  { key: 'size', label: 'T-Shirt-Größe', type: 'select', options: ['S', 'M', 'L'], required: true },
  { key: 'odd', label: 'Unbekannt', type: 'html' },
])
function valid () {
  return {
    contact: { name: ' Nina Neu ', email: 'Nina@Example.org', phone: '0151' },
    consent: true,
    participants: [
      { first_name: 'Ida', last_name: 'Neu', birthday: '2015-03-01', diet: 'vegetarisch', answers: { size: 'M', bus: true } },
      { first_name: 'Ben', last_name: 'Neu', answers: { size: 'S' } },
    ],
  }
}

test('a valid submission is cleaned', () => {
  const out = validateSubmission(valid(), { fields, dietOptions: ['vegetarisch', 'vegan'] })
  assert.deepEqual(out.contact, { name: 'Nina Neu', email: 'nina@example.org', phone: '0151' })
  assert.equal(out.participants.length, 2)
  assert.deepEqual(out.participants[0].answers, { bus: true, size: 'M', odd: null })
  assert.deepEqual(out.participants[1].answers, { bus: false, size: 'S', odd: null })
  assert.equal(out.participants[1].birthday, null)
  assert.equal(fields[2].type, 'text')
})

test('missing or invalid answers are refused with the person and field', () => {
  const body = valid()
  delete body.participants[1].answers.size
  assert.throws(() => validateSubmission(body, { fields }), /Ben: „T-Shirt-Größe“ fehlt/)
  body.participants[1].answers.size = 'XXL'
  assert.throws(() => validateSubmission(body, { fields }), /keinen gültigen Wert/)
})

test('contact, consent, names, diet, duplicates', () => {
  const check = (change, pattern) => {
    const body = valid()
    change(body)
    assert.throws(() => validateSubmission(body, { fields, dietOptions: ['vegetarisch'] }), pattern)
  }
  check(b => {
    b.contact.email = 'nope'
  }, /E-Mail-Adresse/)
  check(b => {
    b.consent = false
  }, /zu/)
  check(b => {
    b.participants = []
  }, /mindestens eine Person/)
  check(b => {
    b.participants[0].last_name = ' '
  }, /Vor- und Nachnamen/)
  check(b => {
    b.participants[0].diet = 'Pizza'
  }, /Ernährung/)
  check(b => {
    b.participants[0].birthday = '2015-13-45'
  }, /Geburtsdatum/)
  check(b => {
    b.participants[1] = { ...b.participants[0] }
  }, /doppelt/)
})

test('closed: switched off, deadline passed, started', () => {
  const now = new Date('2026-10-20T12:00:00Z')
  const event = { registration: true, starts_at: '2026-11-01T10:00:00Z', registration_deadline: '2026-10-25T00:00:00Z' }
  assert.equal(closedReason(event, now), null)
  assert.match(closedReason({ ...event, registration: false }, now), /keine Anmeldung/)
  assert.match(closedReason({ ...event, registration_deadline: '2026-10-19T00:00:00Z' }, now), /Anmeldeschluss/)
  assert.match(closedReason({ ...event, registration_state: 'closed' }, now), /geschlossen/)
  assert.equal(closedReason({ ...event, registration_state: 'open', registration_deadline: '2026-10-19T00:00:00Z' }, now), null)
  assert.match(closedReason({ ...event, registration_state: 'open', starts_at: '2026-10-20T08:00:00Z' }, now), /begonnen/)
  assert.match(closedReason({ ...event, registration_deadline: null, starts_at: '2026-10-20T08:00:00Z' }, now), /begonnen/)
})
