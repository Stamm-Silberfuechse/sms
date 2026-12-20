// Notification center (#273): icons per topic and the time shown next to an entry.
import { format, formatDistanceToNowStrict, isToday, parseISO } from 'date-fns'
import { de } from 'date-fns/locale'

const ICONS: Record<string, string> = {
  announcement: 'mdi-bullhorn-outline',
  feed: 'mdi-image-multiple-outline',
  hook: 'mdi-bell-ring-outline',
  ledger: 'mdi-notebook-check-outline',
  mail: 'mdi-email-check-outline',
  registration: 'mdi-account-plus-outline',
  test: 'mdi-bell-check-outline',
  ticket: 'mdi-message-reply-text-outline',
}

export function topicIcon (topic: string): string {
  return ICONS[topic] ?? 'mdi-bell-outline'
}

/** "vor 5 Minuten" today, a date otherwise */
export function notificationTime (createdAt: string, now = new Date()): string {
  const at = parseISO(createdAt)
  if (isToday(at) && at <= now) {
    return formatDistanceToNowStrict(at, { addSuffix: true, locale: de })
  }
  return format(at, at.getFullYear() === now.getFullYear() ? 'd. MMM, HH:mm' : 'd. MMM yyyy', { locale: de })
}

/** the unread count on the bell: more than 99 is "99+" */
export function badgeText (unread: number): string {
  return unread > 99 ? '99+' : String(unread)
}
