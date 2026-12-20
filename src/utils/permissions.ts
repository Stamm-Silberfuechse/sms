// The areas of the role editor: each with a read and a write permission (write includes read;
// read: null = all members see the area anyway). Mirrors app.permission_keys() (migration 0015).
import type { Permission } from '@/types/db'

export interface Area {
  key: string
  label: string
  hint: string
  read: Permission | null
  write: Permission
  /** a third column, e.g. approving mails */
  extra?: { permission: Permission, label: string }
}

export const AREAS: Area[] = [
  { key: 'persons', label: 'Mitglieder', hint: 'Stammdaten, Haushalte, Logins', read: 'persons.read', write: 'persons.write' },
  { key: 'health', label: 'Gesundheit', hint: 'Gesundheitsdaten und Notfallkontakte aller Mitglieder (Gruppenleitungen sehen ihre Gruppen immer; Fahrten: Einsicht beim Termin vergeben)', read: 'health.read', write: 'health.write' },
  { key: 'bank', label: 'Bankverbindung', hint: 'Kontodaten', read: 'bank.read', write: 'bank.write' },
  { key: 'groups', label: 'Gruppen', hint: 'alle Mitgliedschaften (die Gruppen selbst sehen alle)', read: 'groups.read', write: 'groups.write' },
  { key: 'events', label: 'Termine', hint: 'den Kalender sehen alle', read: null, write: 'events.write' },
  { key: 'registrations', label: 'Anmeldungen', hint: 'Teilnehmerlisten, bezahlt, Teilnahme', read: 'registrations.read', write: 'registrations.write' },
  { key: 'attendance', label: 'Anwesenheit', hint: 'wer bei Gruppenstunden dabei war, auch wie oft (Leitungen sehen ihre Gruppen immer)', read: null, write: 'attendance.read' },
  { key: 'faces', label: 'Personen auf Fotos', hint: 'wer auf welchem Foto ist (entscheidet über die Veröffentlichung)', read: 'faces.read', write: 'faces.write' },
  { key: 'awards', label: 'Auszeichnungen', hint: 'verliehene Auszeichnungen (Halstücher, Nadeln)', read: 'awards.read', write: 'awards.write' },
  {
    key: 'mails', label: 'Mails', hint: 'Rundmails', read: 'mails.read', write: 'mails.write',
    extra: { permission: 'mails.approve', label: 'Freigeben' },
  },
  { key: 'galleries', label: 'Fotos', hint: 'Fotos sehen alle; Schreiben = prüfen und veröffentlichen', read: null, write: 'galleries.write' },
  { key: 'fundsachen', label: 'Fundsachen', hint: 'Fundsachen sehen alle', read: null, write: 'fundsachen.write' },
  { key: 'media', label: 'Medien', hint: 'alle gespeicherten Dateien ansehen (nur lesen)', read: null, write: 'media.read' },
  { key: 'fees', label: 'Beiträge', hint: 'Mitgliedsbeiträge und SEPA-Lastschriften (Kassenbuch); Lastschriften brauchen auch Bankdaten lesen', read: 'fees.read', write: 'fees.write' },
  {
    key: 'ledger', label: 'Kassenbuch', hint: 'Konten, Buchungen und Belege (Kassenbuch); Lesen für Vorstand und Kassenprüfung, Freigeben = zweite Unterschrift bei hohen Beträgen', read: 'ledger.read', write: 'ledger.write',
    extra: { permission: 'ledger.approve', label: 'Freigeben' },
  },
  { key: 'ledgerclaims', label: 'Auslagen einreichen', hint: 'ausgelegtes Geld mit Beleg zur Erstattung einreichen (Leitungen, Kassenbuch-Rollen immer)', read: null, write: 'ledger.submit' },
  { key: 'lists', label: 'Listen', hint: 'eigene Spalten-Ansichten der Mitgliedertabelle anlegen und teilen (Leitungen immer)', read: null, write: 'lists.write' },
  { key: 'documents', label: 'Dokumente', hint: 'Dateien am Mitglied, z. B. Einverständniserklärung (verschlüsselt, jeder Abruf wird protokolliert), und die Einsichtnahme ins Führungszeugnis', read: 'documents.read', write: 'documents.write' },
  { key: 'signatures', label: 'Unterschriften', hint: 'die Unterschriften der Anmeldungen ansehen (verschlüsselt, jeder Abruf wird protokolliert)', read: null, write: 'signatures.read' },
  { key: 'announcements', label: 'Ankündigungen', hint: 'Ankündigungen auf der Startseite anlegen (lesen: die gewählten Gruppen und ihre Familien)', read: null, write: 'announcements.write' },
  { key: 'log', label: 'Protokoll', hint: 'alle Aktionen in der App nachlesen (Verwaltung → Protokoll)', read: null, write: 'log.read' },
  { key: 'tickets', label: 'Tickets', hint: 'Feedback-Tickets lesen und bearbeiten (Verwaltung → Tickets); melden darf jeder Zugang', read: 'tickets.read', write: 'tickets.write' },
  { key: 'feed', label: 'Live-Feed', hint: 'Beiträge während Fahrten schreiben (lesen: Teilnehmende und ihre Familien)', read: null, write: 'feed.write' },
]

export type Level = 'none' | 'read' | 'write'

/** what a role's (stored) permissions mean for one area */
export function levelOf (area: Area, perms: readonly string[]): Level {
  if (perms.includes('all') || perms.includes(area.write)) {
    return 'write'
  }
  if (area.read === null || perms.includes(area.read)) {
    return 'read'
  }
  return 'none'
}

/** sets an area to a level; stores only what's needed (write without its read) */
export function withLevel (area: Area, perms: readonly string[], level: Level): string[] {
  const rest = perms.filter(p => p !== area.write && p !== area.read)
  if (level === 'write') {
    return [...rest, area.write]
  }
  if (level === 'read' && area.read) {
    return [...rest, area.read]
  }
  return rest
}

/** a short German summary, e.g. "Mitglieder: bearbeiten · Mails: lesen, freigeben" */
export function describePermissions (perms: readonly string[]): string {
  if (perms.includes('all')) {
    return 'Alle Rechte'
  }
  const parts = AREAS.flatMap(area => {
    const level = levelOf(area, perms)
    const extra = area.extra && perms.includes(area.extra.permission) ? area.extra.label.toLowerCase() : ''
    if (level === 'write') {
      return [`${area.label}: bearbeiten${extra ? `, ${extra}` : ''}`]
    }
    if (level === 'read' && area.read) {
      return [`${area.label}: lesen${extra ? `, ${extra}` : ''}`]
    }
    return extra ? [`${area.label}: ${extra}`] : []
  })
  if (perms.includes('org.admin')) {
    parts.unshift('Organisation einrichten')
  }
  return parts.join(' · ') || 'keine Rechte'
}
