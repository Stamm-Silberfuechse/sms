// Breadcrumbs of a wide screen: the pages above the current one, by route name (outermost first).
// Pages that are not listed here have none above them (only "Start").
import type { RouteLocationRaw, RouteParams } from 'vue-router'

export const CRUMB_LABELS: Record<string, string> = {
  'home': 'Start',
  'members': 'Mitglieder',
  'member': 'Mitglied',
  'households': 'Haushalte',
  'lists': 'Listen',
  'calendar': 'Kalender',
  'event': 'Termin',
  'galleries': 'Chronik & Fotos',
  'gallery': 'Galerie',
  'mails': 'Mails',
  'admin': 'Verwaltung',
  'admin-mail-templates': 'Mailvorlagen',
  'admin-links': 'Links',
  'admin-announcements': 'Ankündigungen',
}

export const CRUMB_PARENTS: Record<string, string[]> = {
  'member': ['members'],
  'member-photos': ['members', 'member'],
  'groups': ['members'],
  'households': ['members'],
  'household': ['members', 'households'],
  'lists': ['members'],
  'list': ['members', 'lists'],
  'series-attendance': ['calendar'],
  'event': ['calendar'],
  'event-feed': ['calendar', 'event'],
  'gallery': ['galleries'],
  'gallery-tag': ['galleries', 'gallery'],
  'mails-sent': ['mails'],
  'mails-archived': ['mails'],
  'mail-new': ['mails'],
  'mail': ['mails'],
  'admin-logins': ['admin'],
  'admin-organization': ['admin'],
  'admin-hooks': ['admin'],
  'admin-links': ['admin'],
  'admin-announcements': ['admin'],
  'admin-mail-templates': ['admin'],
  'admin-mail-template': ['admin', 'admin-mail-templates'],
  'admin-files': ['admin'],
  'admin-privacy': ['admin'],
  'admin-log': ['admin'],
}

export interface Crumb { title: string, to?: RouteLocationRaw, icon?: string }

/** "🏠 › … › current page": every item but the last links to its page (same route parameters, so a page above an event is that event's) */
export function crumbsFor (name: string | symbol | null | undefined, params: RouteParams, current: string): Crumb[] {
  const above = (typeof name === 'string' ? CRUMB_PARENTS[name] : undefined) ?? []
  return [
    { title: CRUMB_LABELS.home!, to: { name: 'home' }, icon: 'mdi-home-outline' },
    ...above.map(n => ({ title: CRUMB_LABELS[n] ?? n, to: { name: n, params } })),
    { title: current },
  ]
}
