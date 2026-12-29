// Labels and links for the activity log (Verwaltung → Protokoll, public.activity_entries()). Changes of a row reuse
// the field labels of the change history (utils/audit).
import type { RouteLocationRaw } from 'vue-router'
import { type AuditChange, isHidden, isSealedChange } from './audit'

export interface ActivityEntry {
  id: string
  at: string
  by: string | null
  by_name: string
  /** app = a signed-in user, server = sms-api (for a user), system = migrations, provisioning, import */
  via: 'app' | 'server' | 'system'
  action: string
  area: string
  row_id: string | null
  label: string
  refs: Record<string, string>
  changes: Record<string, AuditChange> | Record<string, unknown>
  total: number
}

export const AREA_LABELS: Record<string, string> = {
  organizations: 'Organisation', roles: 'Rolle', group_kinds: 'Gruppenart', field_definitions: 'Feld',
  award_tracks: 'Auszeichnung', award_stages: 'Auszeichnungs-Stufe', organization_colors: 'Farbe', calendars: 'Kalender',
  calendar_groups: 'Kalender-Gruppe', chronik_mottos: 'Chronik-Motto', mail_templates: 'Mailvorlage',
  persons: 'Mitglied', person_details: 'Mitgliedsdaten', emergency_contacts: 'Notfallkontakt', households: 'Haushalt',
  household_members: 'Haushaltsmitglied', person_awards: 'Verleihung', groups: 'Gruppe',
  group_memberships: 'Gruppenmitgliedschaft', events: 'Termin', event_series: 'Terminserie', event_groups: 'Termin-Gruppe',
  event_attendance: 'Anwesenheit', event_registrations: 'Anmeldung', registration_submissions: 'Anmeldeformular',
  event_posts: 'Live-Feed-Beitrag', post_likes: 'Like', galleries: 'Galerie', gallery_photos: 'Foto',
  photo_faces: 'Person auf Foto', mails: 'Mail', mail_recipient_groups: 'Mail-Verteiler', mail_optouts: 'Newsletter-Abmeldung',
  org_positions: 'Amt im Organigramm', fundsachen: 'Fundsache', fundsache_events: 'Fundsachen-Verlauf', login_invitations: 'Einladung', login_blocks: 'Sperre',
  // named actions of sms-api and the app
  logins: 'Zugang', role_members: 'Rolle', storage: 'Dateien', account: 'Konto', mail_delivery: 'Versand',
  fees: 'Beiträge', privacy: 'Datenschutz', website: 'Website', ledger: 'Kassenbuch',
  ledger_accounts: 'Konto (Kassenbuch)', ledger_categories: 'Kategorie (Kassenbuch)', ledger_actions: 'Aktion (Kassenbuch)', ledger_entries: 'Buchung',
  ledger_splits: 'Aufteilung', ledger_receipts: 'Beleg', ledger_years: 'Vereinsjahr',
  person_website: 'Name auf der Website', group_website: 'Gruppe auf der Website',
}

/** the filter chips: areas grouped by topic */
export const TOPICS: Array<{ key: string, label: string, icon: string, areas: string[] }> = [
  { key: 'members', label: 'Mitglieder', icon: 'mdi-account-multiple-outline', areas: ['persons', 'person_details', 'emergency_contacts', 'households', 'household_members', 'person_awards', 'group_memberships'] },
  { key: 'events', label: 'Termine', icon: 'mdi-calendar-outline', areas: ['events', 'event_series', 'event_groups', 'event_attendance', 'event_registrations', 'registration_submissions', 'event_posts', 'post_likes'] },
  { key: 'photos', label: 'Fotos', icon: 'mdi-image-multiple-outline', areas: ['galleries', 'gallery_photos', 'photo_faces', 'chronik_mottos'] },
  { key: 'mails', label: 'Mails', icon: 'mdi-email-outline', areas: ['mails', 'mail_recipient_groups', 'mail_optouts', 'mail_templates', 'mail_delivery'] },
  { key: 'logins', label: 'Zugänge', icon: 'mdi-shield-account-outline', areas: ['logins', 'role_members', 'login_invitations', 'login_blocks', 'account'] },
  { key: 'org', label: 'Organisation', icon: 'mdi-domain', areas: ['organizations', 'roles', 'group_kinds', 'field_definitions', 'award_tracks', 'award_stages', 'organization_colors', 'calendars', 'calendar_groups', 'groups', 'org_positions', 'group_website', 'person_website', 'website'] },
  { key: 'fundsachen', label: 'Fundsachen', icon: 'mdi-tag-multiple-outline', areas: ['fundsachen', 'fundsache_events'] },
  { key: 'ledger', label: 'Kassenbuch', icon: 'mdi-notebook-outline', areas: ['ledger', 'ledger_accounts', 'ledger_categories', 'ledger_actions', 'ledger_entries', 'ledger_splits', 'ledger_receipts', 'ledger_years'] },
  { key: 'files', label: 'Dateien', icon: 'mdi-folder-outline', areas: ['storage'] },
  { key: 'privacy', label: 'Datenschutz', icon: 'mdi-shield-lock-outline', areas: ['privacy'] },
]

const ACTION_LABELS: Record<string, string> = {
  'insert': 'angelegt',
  'update': 'geändert',
  'delete': 'gelöscht',
  'sign_in': 'angemeldet',
  'view_as': 'Rollentausch gestartet',
  'sessions_end': 'überall abgemeldet',
  'login.approved': 'freigeschaltet',
  'login.rejected': 'abgelehnt',
  'login.blocked': 'gesperrt',
  'login.unblocked': 'entsperrt',
  'login.signed_out': 'abgemeldet (alle Sitzungen)',
  'login.mfa_reset': 'zweiter Faktor zurückgesetzt',
  'role.add': 'Rolle vergeben',
  'docs.publish': 'Dokumentation veröffentlicht',
  'role.remove': 'Rolle entzogen',
  'login.link': 'Login verknüpft',
  'login.unlink': 'Login gelöst',
  'login.invite': 'eingeladen',
  'cleanup': 'verwaiste Dateien entfernt',
  'thumbnails': 'Vorschaubilder erzeugt',
  'mail.send': 'versendet',
  'mail.failed': 'Versand fehlgeschlagen',
  'sensitive.read': 'vertrauliche Daten angesehen',
  'ledger.receipt.upload': 'Beleg hochgeladen',
  'ledger.receipt.read': 'Beleg abgerufen',
  'ledger.receipt.delete': 'Beleg gelöscht',
  'document.upload': 'Datei hochgeladen',
  'document.read': 'Datei abgerufen',
  'document.delete': 'Datei gelöscht',
  'signature.read': 'Unterschrift angesehen',
  'sensitive.export': 'vertrauliche Daten exportiert',
  'sensitive.erase': 'Gesundheitsangaben gelöscht',
  'privacy.export': 'Datenauskunft erstellt',
  'privacy.retention': 'fällige Daten gelöscht',
  'sepa.create': 'Lastschrift erstellt',
  'sepa.delete': 'Lastschrift zurückgenommen',
  'sepa.download': 'Lastschrift heruntergeladen',
  'api_token.create': 'API-Token angelegt',
  'api_token.revoke': 'API-Token widerrufen',
  'offline.download': 'Fahrtenmappe heruntergeladen',
}

export const ACTION_FILTERS = [
  { value: 'insert', title: 'Angelegt' },
  { value: 'update', title: 'Geändert' },
  { value: 'delete', title: 'Gelöscht' },
  { value: 'sign_in', title: 'Anmeldungen' },
  { value: 'login', title: 'Zugänge verwaltet' },
  { value: 'role', title: 'Rollen' },
  { value: 'mail', title: 'Mailversand' },
  { value: 'sensitive', title: 'Vertrauliche Daten' },
]

export function actionLabel (action: string): string {
  return ACTION_LABELS[action] ?? action
}

const ERROR_ACTIONS = new Set(['delete', 'sensitive.erase', 'login.rejected', 'login.blocked', 'mail.failed'])
const SUCCESS_ACTIONS = new Set(['insert', 'login.approved', 'role.add', 'mail.send'])

export function actionColor (action: string): string | undefined {
  if (ERROR_ACTIONS.has(action)) {
    return 'error'
  }
  return SUCCESS_ACTIONS.has(action) ? 'success' : undefined
}

export const areaLabel = (area: string) => AREA_LABELS[area] ?? area

/** the page an entry is about, if it still exists somewhere to look at */
export function entryLink (e: Pick<ActivityEntry, 'area' | 'row_id' | 'refs' | 'action'>): RouteLocationRaw | null {
  const id = e.row_id
  if (e.action === 'delete' && !['event_groups', 'event_attendance', 'group_memberships', 'household_members', 'photo_faces', 'person_awards'].includes(e.area)) {
    return null
  }
  switch (e.area) {
    case 'persons': {
      return id ? { name: 'member', params: { id } } : null
    }
    case 'events': {
      return id ? { name: 'event', params: { id } } : null
    }
    case 'galleries': {
      return id ? { name: 'gallery', params: { id } } : null
    }
    case 'mails': {
      return id ? { name: 'mail', params: { id } } : null
    }
    case 'groups': {
      return id ? { name: 'groups', query: { gruppe: id } } : null
    }
  }
  if (e.refs.person_id) {
    return { name: 'member', params: { id: e.refs.person_id } }
  }
  if (e.refs.event_id) {
    return { name: 'event', params: { id: e.refs.event_id } }
  }
  if (e.refs.gallery_id) {
    return { name: 'gallery', params: { id: e.refs.gallery_id } }
  }
  return null
}

/** fields that are bookkeeping, not something anyone typed */
const NOISE = new Set(['id', 'sort', 'key', 'search', 'faces_status', 'like_count'])

/** the changes worth showing in the expanded row: [field, old, new] */
export function changeRows (changes: ActivityEntry['changes']): Array<[string, unknown, unknown]> {
  return Object.entries(changes)
    // encrypted health/bank data: one row per field that changed, without values
    .flatMap(([field, c]): Array<[string, unknown]> => {
      const fields = isSealedChange(c) ? (c as unknown as { fields?: unknown }).fields : undefined
      return Array.isArray(fields) ? fields.map(f => [`${field}.${String(f)}`, c]) : [[field, c]]
    })
    .filter(([field]) => !NOISE.has(field) && !isHidden(field))
    .map(([field, c]): [string, unknown, unknown] => isSealedChange(c)
      ? [field, undefined, c]
      : ((c && typeof c === 'object' && ('old' in c || 'new' in c))
          ? [field, (c as AuditChange).old, (c as AuditChange).new]
          : [field, undefined, c]))
}
