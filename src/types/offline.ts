// The Fahrtenmappe (#284) as sms-api sends it (POST /api/offline/events/:id/bundle) and as it lives, encrypted, on the device.

export interface OfflineField { key: string, label: string, type: string, options: string[] }

export interface OfflineParticipant {
  person_id: string | null
  first_name: string
  last_name: string
  nickname: string
  birthday: string | null
  phone: string
  photo: string | null
  photo_consent: { website: boolean, social: boolean, print: boolean } | null
  health: Record<string, unknown>
  emergency_contacts: { name: string, relation: string, phone: string }[]
  guardians: { name: string, phone: string }[]
  registration: { id: string, diet: string | null, allergies: string | null, answers: Record<string, unknown> } | null
  attended: boolean | null
  guest?: boolean
}

export interface OfflineBundleData {
  id: string
  organization_id: string
  created_at: string
  valid_from: string
  valid_until: string
  event: {
    id: string
    title: string
    description: string
    location: string
    location_lat: number | null
    location_lon: number | null
    starts_at: string
    ends_at: string | null
    all_day: boolean
    end_time_unspecified: boolean
    registration: boolean
    registration_fields: { key: string, label: string }[]
    groups: string[]
  }
  fields: OfflineField[]
  participants: OfflineParticipant[]
  /** noted so far, and those noted on this device (#285) */
  incidents?: OfflineIncident[]
}

export interface OfflineIncident {
  id: string
  person_id: string | null
  registration_id: string | null
  person_name: string
  occurred_at: string
  /** null when the server could not open it */
  text: string | null
}

/** a change made offline, as sent to the server (#285); stored encrypted in the outbox */
export type OutboxPayload
  = | { kind: 'attendance', person_id: string | null, registration_id: string | null, attended: boolean, at: string }
    | ({ kind: 'incident' } & OfflineIncident)

/** an outbox entry on the device: the payload encrypted with the passkey (per bundle), the rest readable */
export interface OutboxMeta {
  id: string
  accountId: string
  bundleId: string
  eventId: string
  organizationId: string
  createdAt: string
  /** why the server refused it (shown, the entry stays until discarded) */
  error: string | null
}
export interface OutboxRecord extends OutboxMeta {
  iv: Uint8Array
  data: ArrayBuffer
}

/** what is stored on the device: the list entries in clear (no personal data), everything else encrypted */
export interface OfflineBundleRecord {
  id: string
  accountId: string
  organizationId: string
  eventId: string
  title: string
  startsAt: string
  endsAt: string | null
  allDay: boolean
  validFrom: string
  validUntil: string
  createdAt: string
  persons: number
  iv: Uint8Array
  data: ArrayBuffer
}

/** the passkey of a login on this device (only its id; the secret it gives is never stored) */
export interface OfflinePasskey {
  accountId: string
  credentialId: string
  createdAt: string
}

/** what the incident dialog hands over (#285) */
export interface IncidentInput {
  participant: OfflineParticipant | null
  /** free text when there is no participant list (event page, online) */
  name: string
  occurredAt: string
  text: string
}
