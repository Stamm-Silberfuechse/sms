// Announcements on the start page (#74): link rules (the same as the database's trigger), the default period and the prefill from an event.
import type { AnnouncementLink } from '@/types/db'
import { addDays } from 'date-fns'

export const MAX_LINKS = 5
export const DEFAULT_DAYS = 30

/** http(s) or an internal path (not "//host", never javascript:) - mirrors app.check_announcement_links() */
export function validUrl (url: string): boolean {
  return /^(?:https?:\/\/\S+|\/[^/\s]\S*|\/)$/i.test(url.trim())
}

export function validLink (link: AnnouncementLink): boolean {
  const label = link.label.trim()
  return label.length > 0 && label.length <= 60 && validUrl(link.url)
}

/** an internal path (opened in the app) or an external address */
export function isInternal (url: string): boolean {
  return url.startsWith('/')
}

/** plain text (an event's description) as editor HTML: a paragraph per block, line breaks kept */
export function textToHtml (text: string): string {
  const escape = (s: string) => s.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
  return text.trim().split(/\n{2,}/).filter(Boolean).map(p => `<p>${escape(p).replaceAll('\n', '<br>')}</p>`).join('')
}

export interface AnnouncementPrefill {
  title: string
  body_html: string
  links: AnnouncementLink[]
  groups: string[]
  event_id: string | null
  /** last day of visibility */
  until: Date
}

interface PrefillEvent {
  id: string
  title: string
  description: string
  starts_at: string
  registration: boolean
  registration_slug: string | null
  registration_deadline: string | null
}

/** what "Auch als Ankündigung veröffentlichen" opens: title, text, groups, a button to the registration or the event, visible until it is over */
export function prefillFromEvent (event: PrefillEvent, groups: string[]): AnnouncementPrefill {
  const link: AnnouncementLink = event.registration && event.registration_slug
    ? { label: 'Zur Anmeldung', url: `/anmeldung/${event.registration_slug}` }
    : { label: 'Zum Termin', url: `/termine/${event.id}` }
  return {
    title: event.title,
    body_html: textToHtml(event.description ?? ''),
    links: [link],
    groups: [...groups],
    event_id: event.id,
    until: new Date(event.registration && event.registration_deadline ? event.registration_deadline : event.starts_at),
  }
}

/** the default period of a new announcement without an event */
export function defaultUntil (from: Date = new Date()): Date {
  return addDays(from, DEFAULT_DAYS)
}

export type Phase = 'current' | 'planned' | 'expired'

export function phaseOf (a: { visible_from: string, visible_until: string | null }, now: Date = new Date()): Phase {
  if (new Date(a.visible_from) > now) {
    return 'planned'
  }
  return a.visible_until && new Date(a.visible_until) <= now ? 'expired' : 'current'
}
