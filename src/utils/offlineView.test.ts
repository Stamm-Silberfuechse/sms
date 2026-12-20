import type { OfflineParticipant } from '@/types/offline'
import { describe, expect, it } from 'vitest'
import { fieldValue, initials, participantKey, refOf, warnings } from './offlineView'

function person (over: Partial<OfflineParticipant> = {}): OfflineParticipant {
  return {
    person_id: 'p', first_name: 'Kim', last_name: 'Kind', nickname: '', birthday: null, phone: '', photo: null, photo_consent: null,
    health: {}, emergency_contacts: [], guardians: [], registration: null, attended: null, ...over,
  }
}
const fields = [
  { key: 'allergies', label: 'Allergien und Unverträglichkeiten', type: 'textarea', options: [] },
  { key: 'medication', label: 'Medikamente', type: 'textarea', options: [] },
  { key: 'swimmer', label: 'Schwimmer', type: 'boolean', options: [] },
]

describe('Fahrtenmappe display', () => {
  it('writes field values in German', () => {
    expect(fieldValue('boolean', true)).toBe('Ja')
    expect(fieldValue('boolean', false)).toBe('Nein')
    expect(fieldValue('date', '2025-03-04')).toBe('4. März 2025')
    expect(fieldValue('text', null)).toBe('')
    expect(fieldValue('select', ['a', 'b'])).toBe('a, b')
  })

  it('marks allergies and medication from the person and the registration, not "keine"', () => {
    const p = person({ health: { allergies: 'Nüsse', medication: 'keine', swimmer: false }, registration: { id: 'r', diet: '', allergies: 'Laktose', answers: {} } })
    expect(warnings(p, { fields })).toEqual(['Nüsse', 'Laktose'])
    expect(warnings(person({ health: { allergies: 'nein' } }), { fields })).toEqual([])
  })

  it('has initials for persons without a photo', () => {
    expect(initials({ first_name: 'kim', last_name: 'Kind' })).toBe('KK')
  })

  it('names participants and outbox entries by their ids', () => {
    expect(participantKey(person())).toBe('p')
    expect(participantKey(person({ person_id: null, registration: { id: 'r', diet: '', allergies: '', answers: {} } }))).toBe('r')
    expect(refOf({ kind: 'attendance', person_id: 'p', registration_id: null, attended: true, at: '' })).toBe('p')
    expect(refOf({ kind: 'incident', id: 'i', person_id: null, registration_id: null, person_name: '', occurred_at: '', text: 'x' })).toBe('i')
  })
})
