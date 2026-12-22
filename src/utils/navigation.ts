// The pages under "Verwaltung", shared by the navigation and the overview page.
import type { Permission } from '@/types/db'

interface Can { can: (p: Permission) => boolean }
interface NavSession extends Can { isLeader: boolean, persons: unknown[] }

/** `tour` names the entry for the introduction (data-tour in the navigation) */
export interface NavItem { title: string, icon: string, to: { name: string }, show: boolean, tour: string, exact?: boolean, active?: (path: string) => boolean }

/** the entries of the navigation drawer (without Verwaltung, Mein Konto, Einstellungen) */
export function mainPages (session: NavSession): NavItem[] {
  const seesMembers = session.can('persons.read') || session.isLeader
  return [
    // only on the overview itself, not on every page below "/"
    { title: 'Übersicht', icon: 'mdi-view-dashboard-outline', to: { name: 'home' }, exact: true, show: true, tour: 'home' },
    // members, groups and lists: one entry, tabs on the pages (PeopleTabs)
    {
      title: seesMembers ? 'Mitglieder' : 'Gruppen',
      icon: 'mdi-account-multiple-outline',
      to: { name: seesMembers ? 'members' : 'groups' },
      active: (path: string) => /^\/(?:mitglieder|gruppen)(?:\/|$)/.test(path),
      show: true,
      tour: 'people',
    },
    // logins without the member pages have no tab for it
    { title: 'Organigramm', icon: 'mdi-sitemap-outline', to: { name: 'org-chart-view' }, show: !seesMembers, tour: 'org-chart' },
    {
      title: 'Kassenbuch',
      icon: 'mdi-notebook-outline',
      to: { name: 'ledger' },
      active: (path: string) => path.startsWith('/kassenbuch'),
      show: session.can('ledger.read') || session.can('fees.read'),
      tour: 'ledger',
    },
    // everyone who may hand in claims; the treasury has them as a tab of the Kassenbuch
    {
      title: 'Auslagen',
      icon: 'mdi-cash-refund',
      to: { name: 'claims' },
      show: !session.can('ledger.read') && (session.can('ledger.submit') || session.isLeader),
      tour: 'claims',
    },
    { title: 'Kalender', icon: 'mdi-calendar-outline', to: { name: 'calendar' }, show: true, tour: 'calendar' },
    { title: 'Fundsachen', icon: 'mdi-tag-multiple-outline', to: { name: 'fundsachen' }, show: true, tour: 'fundsachen' },
    { title: 'Chronik', icon: 'mdi-book-open-page-variant-outline', to: { name: 'galleries' }, show: true, tour: 'galleries' },
    { title: 'Mails', icon: 'mdi-email-outline', to: { name: 'mails' }, active: (path: string) => path.startsWith('/mails'), show: session.can('mails.read'), tour: 'mails' },
  ].filter(i => i.show)
}

export function adminPages (session: Can) {
  return [
    {
      title: 'Zugänge & Rollen',
      description: 'Wer sich anmelden kann, Einladungen und Rollen',
      icon: 'mdi-shield-account-outline',
      to: { name: 'admin-logins' },
      show: session.can('org.admin') || session.can('persons.write'),
    },
    {
      title: 'Organisation',
      description: 'Name, Farben, Absendeadressen, Rollen, Gruppenarten, Felder und Kalender',
      icon: 'mdi-domain',
      to: { name: 'admin-organization' },
      show: session.can('org.admin'),
    },
    {
      title: 'Mailvorlagen',
      description: 'Wie Mails aussehen (MJML): Kopf, Farben, Fußzeile',
      icon: 'mdi-email-edit-outline',
      to: { name: 'admin-mail-templates' },
      show: session.can('org.admin'),
    },
    {
      title: 'Benachrichtigungen',
      description: 'Wer bei welchem Ereignis eine Mail oder Push bekommt',
      icon: 'mdi-bell-cog-outline',
      to: { name: 'admin-hooks' },
      show: session.can('org.admin'),
    },
    {
      title: 'Dateien',
      description: 'Speicher je Bereich, verwaiste Dateien aufräumen und alle Dateien ansehen',
      icon: 'mdi-folder-multiple-image',
      to: { name: 'admin-files' },
      show: session.can('org.admin') || session.can('media.read'),
    },
    {
      title: 'Datenschutz',
      description: 'Verschlüsselung, Aufbewahrung und Löschen, Datenschutzhinweise und Impressum',
      icon: 'mdi-shield-lock-outline',
      to: { name: 'admin-privacy' },
      show: session.can('org.admin'),
    },
    {
      title: 'Tickets',
      description: 'Wünsche, Fehler und Änderungen, die über den Feedback-Button gemeldet wurden',
      icon: 'mdi-ticket-outline',
      to: { name: 'admin-tickets' },
      show: session.can('tickets.read'),
    },
    {
      title: 'Protokoll',
      description: 'Jede Aktion: wer hat wann was angelegt, geändert, gelöscht, freigeschaltet oder versendet',
      icon: 'mdi-text-box-search-outline',
      to: { name: 'admin-log' },
      show: session.can('log.read'),
    },
  ].filter(p => p.show)
}
