// Display helpers of the Fahrtenmappe (#284), plain functions so they can be tested.
import type { OfflineBundleData, OfflineParticipant, OutboxPayload } from '@/types/offline'
import { formatDate } from './format'

/** a stored field value as text: "Ja"/"Nein", dates in German, lists joined; empty values as '' */
export function fieldValue (type: string, value: unknown): string {
  if ([null, undefined, ''].includes(value as string | null | undefined)) {
    return ''
  }
  if (typeof value === 'boolean') {
    return value ? 'Ja' : 'Nein'
  }
  if (Array.isArray(value)) {
    return value.map(String).join(', ')
  }
  if (type === 'date' && typeof value === 'string' && /^\d{4}-\d{2}-\d{2}/.test(value)) {
    return formatDate(value)
  }
  return String(value).trim()
}

export function initials (p: Pick<OfflineParticipant, 'first_name' | 'last_name'>) {
  return `${p.first_name.charAt(0)}${p.last_name.charAt(0)}`.toUpperCase()
}

/** a participant's id in the bundle: the registration (events with registration) or the person */
export function participantKey (p: Pick<OfflineParticipant, 'person_id' | 'registration'>): string {
  return p.registration?.id ?? p.person_id ?? ''
}

/** what an outbox entry is about: the incident or the participant (to mark what is not sent yet) */
export function refOf (payload: OutboxPayload): string {
  return payload.kind === 'incident' ? payload.id : (payload.registration_id ?? payload.person_id ?? '')
}

/** health keys that matter at once (allergies, medication): marked in the list */
const URGENT = /allerg|medik|medic|unvertr/i

/** what to know at a glance: allergies/medication (health section or registration) */
export function warnings (p: OfflineParticipant, bundle: Pick<OfflineBundleData, 'fields'>): string[] {
  const out = bundle.fields
    .filter(f => URGENT.test(f.key) || URGENT.test(f.label))
    .map(f => fieldValue(f.type, p.health[f.key]))
    .filter(v => v !== '' && !/^(?:nein|keine?|-)$/i.test(v))
  const allergies = p.registration?.allergies?.trim()
  if (allergies && !/^(?:nein|keine?|-)$/i.test(allergies)) {
    out.push(allergies)
  }
  return [...new Set(out)]
}
