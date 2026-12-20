import type { RegistrationRow } from './registrations'
import { describe, expect, it } from 'vitest'
import { answerText, closedReason, myRegistrations, registrationsCsv, registrationStatus } from './registrations'

describe('registrations', () => {
  const now = new Date('2026-10-20T12:00:00Z')
  const event = { registration: true, starts_at: '2026-11-01T10:00:00Z', registration_deadline: '2026-10-25T00:00:00Z' }

  it('is open until the deadline, then until the start', () => {
    expect(closedReason(event, now)).toBeNull()
    expect(closedReason({ ...event, registration_deadline: '2026-10-19T00:00:00Z' }, now)).toBe('Anmeldeschluss vorbei')
    expect(closedReason({ ...event, registration_deadline: null, starts_at: '2026-10-20T08:00:00Z' }, now)).toBe('Der Termin hat begonnen')
    expect(closedReason({ ...event, registration: false }, now)).toBe('Keine Anmeldung')
  })

  it('can be closed and opened by hand', () => {
    expect(closedReason({ ...event, registration_state: 'closed' }, now)).toBe('Geschlossen')
    expect(closedReason({ ...event, registration_state: 'open', registration_deadline: '2026-10-19T00:00:00Z' }, now)).toBeNull()
    expect(closedReason({ ...event, registration_state: 'open', starts_at: '2026-10-20T08:00:00Z' }, now)).toBe('Der Termin hat begonnen')
    expect(registrationStatus({ ...event, registration_state: 'closed' }, now).label).toBe('geschlossen')
    expect(registrationStatus({ ...event, registration_state: 'open', registration_deadline: '2026-10-19T00:00:00Z' }, now).label).toBe('offen (von Hand geöffnet)')
    expect(registrationStatus(event, now).label).toMatch(/^offen bis 25\.10\.2026/)
  })

  it('shows answers as text', () => {
    expect(answerText({ type: 'boolean' }, true)).toBe('ja')
    expect(answerText({ type: 'boolean' }, false)).toBe('nein')
    expect(answerText({ type: 'date' }, '2026-12-24')).toBe('24.12.2026')
    expect(answerText({ type: 'text' }, null)).toBe('')
  })

  it('exports one line per participant with the event\'s own fields', () => {
    const row = {
      first_name: 'Ida', last_name: 'Neu', birthday: '2015-03-01', status: 'cancelled', paid: false, payment_method: null, paid_on: null, payment_note: '', attended: true, diet: 'vegan', allergies: '',
      answers: { swim: true }, person_id: null, created_at: '2026-10-20T10:00:00Z',
      submission: { contact_name: 'Nina Neu', contact_email: 'nina@example.org', contact_phone: '', comment: 'Hallo; danke' },
    } as unknown as RegistrationRow
    const lines = registrationsCsv([row], [{ key: 'swim', label: 'Schwimmer', type: 'boolean', options: [], required: false }]).trim().split('\r\n')
    expect(lines[0]).toContain('Bezahlt;Zahlungsart;Bezahlt am;Zahlungsnotiz;Teilgenommen;Ernährung;Allergien;Schwimmer;Kontakt')
    expect(lines[1]).toContain('Ida;Neu;01.03.2015;Abgemeldet;nein;;;;ja;vegan;;ja;Nina Neu;nina@example.org;;"Hallo; danke"')
  })
})

describe('myRegistrations', () => {
  const event = (id: string, starts_at: string) => ({ id, title: id, starts_at, ends_at: null, all_day: true, cover_thumb_path: null })
  const people = [{ id: 'p1', first_name: 'Eli' }, { id: 'p2', first_name: 'Kai' }]

  it('groups by event, names everybody once, soonest first, without cancelled ones', () => {
    const rows = [
      { event_id: 'b', person_id: 'p1', status: 'registered' as const, events: event('b', '2027-02-01') },
      { event_id: 'a', person_id: 'p1', status: 'registered' as const, events: event('a', '2027-01-01') },
      { event_id: 'a', person_id: 'p2', status: 'registered' as const, events: event('a', '2027-01-01') },
      { event_id: 'c', person_id: 'p1', status: 'cancelled' as const, events: event('c', '2027-03-01') },
    ]
    const mine = myRegistrations(rows, people)
    expect(mine.map(m => m.event.id)).toEqual(['a', 'b'])
    expect(mine[0]!.names).toEqual(['Eli', 'Kai'])
  })
})
