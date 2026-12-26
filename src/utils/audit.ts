import type { FieldDefinition } from '@/types/db'
// Labels and values for the change history (public.audit_log, read through audit_entries()).
import { format, parseISO } from 'date-fns'
import { de } from 'date-fns/locale'

/** a change; for encrypted data (health, bank, diet, allergies, answers) only that it happened, never the value */
export interface AuditChange { old?: unknown, new?: unknown, sealed?: boolean, action?: 'set' | 'changed' | 'removed' }

const SEALED_ACTIONS = { set: 'eingetragen', changed: 'geändert', removed: 'entfernt' }

export function isSealedChange (change: unknown): change is AuditChange & { sealed: true } {
  return !!change && typeof change === 'object' && (change as AuditChange).sealed === true
}

/** "geändert" etc. for a change of encrypted data */
export function sealedText (change: AuditChange): string {
  return SEALED_ACTIONS[change.action ?? 'changed'] ?? 'geändert'
}

export interface AuditEntry {
  id: number
  at: string
  by: string | null
  by_name: string
  source: string
  section: string
  action: 'insert' | 'update' | 'delete'
  changes: Record<string, AuditChange>
}

export interface LabelContext {
  fields: FieldDefinition[]
  groups: Map<string, { name: string }>
  calendars: Map<string, { name: string }>
  /** households and persons the page already knows, by id */
  names?: Map<string, string>
}

const LABELS: Record<string, Record<string, string>> = {
  persons: {
    first_name: 'Vorname', last_name: 'Nachname', nickname: 'Fahrtenname', birthday: 'Geburtstag',
    birthplace: 'Geburtsort', nationality: 'Staatsangehörigkeit', email: 'E-Mail', phone: 'Telefon',
    mobile: 'Mobil', status: 'Status', member_no: 'Mitgliedsnummer', member_since: 'Mitglied seit',
    member_until: 'Mitglied bis', photo_consent: 'Fotoerlaubnis Website', photo_consent_at: 'Fotoerlaubnis Website am',
    photo_consent_social: 'Fotoerlaubnis Social Media', photo_consent_social_at: 'Fotoerlaubnis Social Media am',
    photo_consent_print: 'Fotoerlaubnis Print', photo_consent_print_at: 'Fotoerlaubnis Print am',
    photo_path: 'Profilbild', account_id: 'Login', external_ref: 'Import-Kennung',
  },
  emergency_contacts: { name: 'Name', relation: 'Beziehung', phone: 'Telefon', email: 'E-Mail', sort: 'Reihenfolge', person_id: 'Person' },
  household_members: { household_id: 'Haushalt', role: 'Rolle', person_id: 'Person' },
  group_memberships: { group_id: 'Gruppe', function: 'Funktion', since: 'Seit', person_id: 'Person' },
  households: {
    name: 'Bezeichnung', street: 'Straße', zip: 'PLZ', city: 'Ort', country: 'Land', phone: 'Telefon',
    email: 'E-Mail', external_ref: 'Import-Kennung',
  },
  events: {
    title: 'Titel', starts_at: 'Beginn', ends_at: 'Ende', all_day: 'Ganztägig', end_time_unspecified: 'Ende offen',
    show_in_calendar: 'Im Kalender zeigen', location: 'Ort', calendar_id: 'Kalender', description: 'Beschreibung',
    attachments: 'Anhänge', registration: 'Anmeldung', registration_deadline: 'Anmeldeschluss', registration_state: 'Anmeldung (Zustand)',
    registration_fee: 'Teilnahmebeitrag', registration_limit: 'Plätze', registration_info: 'Hinweise zur Anmeldung',
    registration_fields: 'Anmeldefelder', registration_slug: 'Anmeldelink', series_id: 'Serie', external_ref: 'Import-Kennung',
    in_chronik: 'In der Chronik', google_event_id: 'Google-Termin', report_html: 'Fahrtenbericht', report_author_person_id: 'Bericht von', report_author_name: 'Bericht von',
    report_public: 'Bericht öffentlich', report_updated_at: 'Bericht aktualisiert', cover_photo_id: 'Titelbild', cover_focus_y: 'Bildausschnitt des Titelbilds', feed_enabled: 'Live-Feed', awards_enabled: 'Auszeichnungen verleihen',
  },
  event_groups: { group_id: 'Gruppe' },
  galleries: {
    title: 'Titel', description: 'Beschreibung', published: 'Veröffentlicht', published_at: 'Veröffentlicht am',
    public_slug: 'Öffentlicher Link', cover_photo_id: 'Titelbild', event_id: 'Termin',
  },
  gallery_photos: {
    caption: 'Bildunterschrift', camera: 'Kamera', original_name: 'Dateiname',
    taken_at_source: 'Herkunft der Aufnahmezeit', taken_at: 'Aufgenommen', review: 'Prüfung', path: 'Bild', thumbnail_path: 'Vorschaubild', poster_at: 'Cover (Stelle im Video, s)',
    width: 'Breite', height: 'Höhe', size: 'Dateigröße', gallery_id: 'Galerie', faces_checked: 'Personen fertig markiert',
    photographer_person_id: 'Fotograf*in', photographer_name: 'Fotograf*in',
  },
  photo_faces: {
    person_id: 'Person', identity: 'Art', box: 'Rahmen', confirmed: 'Bestätigt', confidence: 'Sicherheit', source: 'Herkunft',
  },
}

/** the same field name means the same in every table (the activity log covers all of them) */
const COMMON: Record<string, string> = {
  name: 'Name', title: 'Titel', label: 'Bezeichnung', description: 'Beschreibung', color: 'Farbe', badge_color: 'Farbe des Abzeichens',
  light: 'Helles Design', dark: 'Dunkles Design', permissions: 'Rechte', short_name: 'Kurzname', settings: 'Einstellungen',
  subject: 'Betreff', body_html: 'Text', body_plain: 'Text', status: 'Status', sender: 'Absendeadresse', attended: 'Dabei', note: 'Notiz',
  stage: 'Stufe', awarded_on: 'Verliehen am', event_id: 'Termin', person_id: 'Person', group_id: 'Gruppe', calendar_id: 'Kalender',
  account_id: 'Login', email: 'E-Mail', reason: 'Grund', visibility: 'Sichtbar für', registration_enabled: 'Anmeldungen möglich',
  in_chronik: 'In der Chronik', parent_id: 'Übergeordnete Gruppe', kind: 'Art', type: 'Art', options: 'Auswahlmöglichkeiten',
  required: 'Pflichtfeld', active: 'Angezeigt', section: 'Bereich', data: 'Daten', motto: 'Motto', year: 'Jahr', body: 'Text',
  role: 'Rolle', published: 'Veröffentlicht', location: 'Ort', media: 'Fotos',
  // details of actions of sms-api
  recipients: 'Empfänger*innen', dry_run: 'Testmodus', removed: 'Entfernt', bytes: 'Größe (Bytes)', created: 'Erzeugt',
  failed: 'Fehlgeschlagen', sessions: 'Sitzungen', devices: 'Geräte', emailed: 'Per Mail verschickt', error: 'Fehler', person: 'Mitglied',
}

/** derived from other fields (coordinates follow the address) */
const HIDDEN = new Set(['lat', 'lon', 'location_lat', 'location_lon', 'thumbnail_path', 'width', 'height', 'size', 'cover_path', 'cover_thumb_path', 'report_updated_at'])

const ENUMS: Record<string, Record<string, string>> = {
  status: { applicant: 'Anwärter', active: 'Aktiv', paused: 'Pausiert', former: 'Ehemalig', none: 'Kein Mitglied' },
  role: { guardian: 'Erziehungsberechtigt', child: 'Kind', adult: 'Erwachsen' },
  function: { member: 'Mitglied', leader: 'Leitung' },
  review: { pending: 'Ungeprüft', approved: 'Freigegeben', blocked: 'Gesperrt' },
  identity: { person: 'Person', unknown: 'Unbekannt', unrecognizable: 'Nicht erkennbar' },
}

const OBJECT_FIELDS = new Set(['attachments', 'registration_fields', 'box'])

export function isHidden (field: string): boolean {
  return HIDDEN.has(field)
}

/** the changed fields worth showing, in the order they were recorded */
export function visibleChanges (changes: Record<string, AuditChange>): Array<[string, AuditChange]> {
  return Object.entries(changes).filter(([field]) => !isHidden(field))
}

export function fieldLabel (source: string, field: string, ctx: LabelContext): string {
  const [head, ...rest] = field.split('.')
  if (rest.length > 0 && (head === 'custom' || head === 'data')) {
    const key = rest.join('.')
    const section = source === 'persons' ? 'general' : undefined
    const def = ctx.fields.find(f => f.key === key && (section === undefined || f.section === section))
    return def?.label ?? key
  }
  return LABELS[source]?.[field] ?? COMMON[field] ?? field
}

function fieldType (field: string, ctx: LabelContext) {
  const key = field.split('.').slice(1).join('.')
  return key ? ctx.fields.find(f => f.key === key)?.type : undefined
}

function lookupName (value: string, source: string, field: string, ctx: LabelContext): string {
  const map = field === 'group_id' ? ctx.groups : (field === 'calendar_id' ? ctx.calendars : undefined)
  const name = map?.get(value)?.name ?? ctx.names?.get(value)
  if (name) {
    return name
  }
  return field === 'household_id' ? 'ein Haushalt' : '–'
}

export function formatValue (source: string, field: string, value: unknown, ctx: LabelContext): string {
  if ([null, undefined, ''].includes(value as null)) {
    return '–'
  }
  if (typeof value === 'boolean') {
    return value ? 'ja' : 'nein'
  }
  if (typeof value === 'object' || OBJECT_FIELDS.has(field)) {
    return 'geändert'
  }
  const text = String(value)
  const enumKey = field.includes('.') ? '' : field
  if (ENUMS[enumKey]?.[text]) {
    return ENUMS[enumKey][text]
  }
  if (['photo_path', 'path', 'cover_path', 'cover_photo_id'].includes(field)) {
    return 'geändert'
  }
  if (field.endsWith('_id') && field !== 'external_ref') {
    return lookupName(text, source, field, ctx)
  }
  if (fieldType(field, ctx) === 'boolean') {
    return text === 'true' ? 'ja' : (text === 'false' ? 'nein' : text)
  }
  if (/^\d{4}-\d{2}-\d{2}$/.test(text)) {
    return format(parseISO(text), 'dd.MM.yyyy', { locale: de })
  }
  if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(text)) {
    return format(parseISO(text), 'dd.MM.yyyy HH:mm', { locale: de })
  }
  return text
}

export type AuditCategory = 'general' | 'health' | 'bank' | 'household' | 'groups' | 'photos'

/** which filter chip an entry belongs to */
export function categoryOf (entry: Pick<AuditEntry, 'source' | 'section'>): AuditCategory {
  if (entry.section === 'health' || entry.section === 'bank') {
    return entry.section
  }
  switch (entry.source) {
    case 'households':
    case 'household_members': {
      return 'household'
    }
    case 'group_memberships':
    case 'event_groups': {
      return 'groups'
    }
    case 'photo_faces':
    case 'gallery_photos': {
      return 'photos'
    }
    default: {
      return 'general'
    }
  }
}

export const CATEGORY_LABELS: Record<AuditCategory, string> = {
  general: 'Allgemein', health: 'Gesundheit', bank: 'Bank', household: 'Haushalt', groups: 'Gruppen', photos: 'Fotos',
}

/** entries are newest first; keep that order, grouped by calendar day (local time) */
export function groupByDay (entries: AuditEntry[]): Array<{ day: string, entries: AuditEntry[] }> {
  const groups: Array<{ day: string, entries: AuditEntry[] }> = []
  for (const entry of entries) {
    const day = format(parseISO(entry.at), 'EEEE, d. MMMM yyyy', { locale: de })
    const last = groups.at(-1)
    if (last?.day === day) {
      last.entries.push(entry)
    } else {
      groups.push({ day, entries: [entry] })
    }
  }
  return groups
}

/** long or formatted text is shown folded */
export function isLongText (value: string): boolean {
  return value.length > 80 || /<[a-z][\s\S]*>/i.test(value)
}
