// Feedback tickets (#268): kinds and states with their German labels.
import type { TicketKind, TicketStatus } from '@/types/db'

export const TICKET_KINDS: Array<{ value: TicketKind, title: string, icon: string }> = [
  { value: 'fehler', title: 'Fehler', icon: 'mdi-bug-outline' },
  { value: 'wunsch', title: 'Wunsch', icon: 'mdi-lightbulb-on-outline' },
  { value: 'aenderung', title: 'Änderung', icon: 'mdi-pencil-ruler-outline' },
]

export const TICKET_STATUSES: Array<{ value: TicketStatus, title: string, color: string | undefined }> = [
  { value: 'offen', title: 'Offen', color: 'warning' },
  { value: 'in_arbeit', title: 'In Arbeit', color: 'info' },
  { value: 'erledigt', title: 'Erledigt', color: 'success' },
  { value: 'abgelehnt', title: 'Abgelehnt', color: undefined },
]

export const kindTitle = (k: TicketKind) => TICKET_KINDS.find(x => x.value === k)?.title ?? k
export const kindIcon = (k: TicketKind) => TICKET_KINDS.find(x => x.value === k)?.icon ?? 'mdi-help'
export const statusTitle = (s: TicketStatus) => TICKET_STATUSES.find(x => x.value === s)?.title ?? s
export const statusColor = (s: TicketStatus) => TICKET_STATUSES.find(x => x.value === s)?.color

/** the stored address of a page as a path inside the app (for the link in the table); anything foreign stays as it is */
export function pagePath (url: string): string {
  try {
    const u = new URL(url)
    return u.origin === window.location.origin ? `${u.pathname}${u.search}${u.hash}` : url
  } catch {
    return url
  }
}
