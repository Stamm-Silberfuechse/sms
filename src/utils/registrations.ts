// Event registrations: open or not, answers as text, CSV export.
import type { Event, EventRegistration, RegistrationField, RegistrationStatus, RegistrationSubmission } from '@/types/db'
import { format, parseISO } from 'date-fns'
import { toCsv } from './csv'
import { PAYMENT_LABELS } from './payments'

export const STATUS_LABELS: Record<RegistrationStatus, string> = {
  registered: 'Angemeldet',
  cancelled: 'Abgemeldet',
}

export const STATUS_COLORS: Record<RegistrationStatus, string> = { registered: 'success', cancelled: 'grey' }

export const STATUS_ICONS: Record<RegistrationStatus, string> = {
  registered: 'mdi-account-check-outline', cancelled: 'mdi-account-cancel-outline',
}

/** null while registration is open, else why not (same rules as the server) */
export function closedReason (e: Pick<Event, 'registration' | 'starts_at' | 'registration_deadline' | 'registration_state'>, now = new Date()): string | null {
  if (!e.registration) {
    return 'Keine Anmeldung'
  }
  if (parseISO(e.starts_at) <= now) {
    return 'Der Termin hat begonnen'
  }
  if (e.registration_state === 'closed') {
    return 'Geschlossen'
  }
  // opened by hand: the deadline no longer counts
  if (e.registration_state !== 'open' && e.registration_deadline && parseISO(e.registration_deadline) <= now) {
    return 'Anmeldeschluss vorbei'
  }
  return null
}

/** the state of the registration for chips and subtitles */
export function registrationStatus (e: Pick<Event, 'registration' | 'starts_at' | 'registration_deadline' | 'registration_state'>, now = new Date()): { label: string, color: string } {
  if (parseISO(e.starts_at) <= now) {
    return { label: 'Termin hat begonnen', color: 'grey' }
  }
  const reason = closedReason(e, now)
  if (reason) {
    return { label: reason === 'Geschlossen' ? 'geschlossen' : reason.toLowerCase(), color: 'warning' }
  }
  if (e.registration_state === 'open') {
    return { label: 'offen (von Hand geöffnet)', color: 'success' }
  }
  return { label: e.registration_deadline ? `offen bis ${format(parseISO(e.registration_deadline), 'dd.MM.yyyy HH:mm')}` : 'offen bis zum Beginn', color: 'success' }
}

export function registrationLink (slug: string): string {
  return `${location.origin}/anmeldung/${slug}`
}

export function answerText (field: Pick<RegistrationField, 'type'>, value: unknown): string {
  if ([null, undefined, ''].includes(value as string | null | undefined)) {
    return ''
  }
  if (field.type === 'boolean') {
    return value === true ? 'ja' : 'nein'
  }
  if (field.type === 'date' && typeof value === 'string') {
    return format(parseISO(value), 'dd.MM.yyyy')
  }
  return String(value)
}

export type RegistrationRow = EventRegistration & { submission: RegistrationSubmission }

export function registrationsCsv (rows: RegistrationRow[], fields: RegistrationField[]): string {
  return toCsv(
    ['Vorname', 'Nachname', 'Geburtsdatum', 'Status', 'Bezahlt', 'Zahlungsart', 'Bezahlt am', 'Zahlungsnotiz', 'Teilgenommen', 'Ernährung', 'Allergien',
      ...fields.map(f => f.label), 'Kontakt', 'E-Mail', 'Telefon', 'Anmerkungen', 'Angemeldet am', 'Mitglied'],
    rows.map(r => [
      r.first_name, r.last_name, r.birthday ? format(parseISO(r.birthday), 'dd.MM.yyyy') : '', STATUS_LABELS[r.status],
      r.paid ? 'ja' : 'nein', r.payment_method ? PAYMENT_LABELS[r.payment_method] : '', r.paid_on ? format(parseISO(r.paid_on), 'dd.MM.yyyy') : '', r.payment_note,
      r.attended === null ? '' : (r.attended ? 'ja' : 'nein'), r.diet, r.allergies, ...fields.map(f => answerText(f, r.answers?.[f.key])),
      r.submission.contact_name, r.submission.contact_email, r.submission.contact_phone, r.submission.comment,
      format(parseISO(r.created_at), 'dd.MM.yyyy HH:mm'), r.person_id ? 'ja' : 'nein',
    ]),
  )
}

export interface MyRegistrationRow {
  event_id: string
  person_id: string
  status: RegistrationStatus
  events: Pick<Event, 'id' | 'title' | 'starts_at' | 'ends_at' | 'all_day' | 'cover_thumb_path'>
}

export interface MyRegistration {
  event: MyRegistrationRow['events']
  /** first names of those registered */
  names: string[]
}

/** the upcoming events a login (or its household) is registered for: one entry per event, soonest first, cancelled ones left out */
export function myRegistrations (rows: MyRegistrationRow[], people: Array<{ id: string, first_name: string }>): MyRegistration[] {
  const byEvent = new Map<string, MyRegistration>()
  for (const r of rows.filter(r => r.status !== 'cancelled')) {
    const entry = byEvent.get(r.event_id) ?? { event: r.events, names: [] }
    const name = people.find(p => p.id === r.person_id)?.first_name
    if (name && !entry.names.includes(name)) {
      entry.names.push(name)
    }
    byEvent.set(r.event_id, entry)
  }
  return [...byEvent.values()]
    .toSorted((a, b) => a.event.starts_at.localeCompare(b.event.starts_at))
}
