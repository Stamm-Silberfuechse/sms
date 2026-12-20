import type { Event } from '@/types/db'
import { addDays, format, isSameDay, isSameMonth, isSameYear, parseISO, subDays } from 'date-fns'
import { de } from 'date-fns/locale'

/** last day of an event (all-day events store the exclusive end: midnight after the last day) */
export function lastDay (e: Pick<Event, 'starts_at' | 'ends_at' | 'all_day'>): Date {
  const start = parseISO(e.starts_at)
  if (!e.ends_at) {
    return start
  }
  const end = parseISO(e.ends_at)
  return e.all_day ? subDays(end, 1) : end
}

/**
 * "Sa, 14. Mai 2027", "Fr, 14. – Mo, 17. Mai 2027" (the month only once when it is the same), "Mi, 30. Dezember – Do, 2. Januar",
 * "Fr, 14. Mai 2027, 18:00–20:00"; the year is left out when it's the current one
 */
export function formatRange (e: Pick<Event, 'starts_at' | 'ends_at' | 'all_day'>): string {
  const start = parseISO(e.starts_at)
  const end = lastDay(e)
  const now = new Date()
  const sameYear = isSameYear(start, end)
  const showYear = (d: Date) => !isSameYear(d, now) || !sameYear
  const day = (d: Date) => format(d, showYear(d) ? 'EEEEEE, d. MMMM yyyy' : 'EEEEEE, d. MMMM', { locale: de })
  // the first day without its month when the last day names it too
  const first = isSameDay(start, end) || !isSameMonth(start, end) || !sameYear
    ? day(start)
    : format(start, 'EEEEEE, d.', { locale: de })
  const time = (d: Date) => format(d, 'HH:mm')
  if (e.all_day) {
    return isSameDay(start, end) ? day(start) : `${first} – ${day(end)}`
  }
  if (!e.ends_at) {
    return `${day(start)}, ${time(start)}`
  }
  return isSameDay(start, end)
    ? `${day(start)}, ${time(start)}–${time(end)}`
    : `${first}, ${time(start)} – ${day(end)}, ${time(end)}`
}

/** local date + "HH:mm" -> ISO timestamp */
export function combine (date: Date, time: string): string {
  const [h, m] = time.split(':').map(Number)
  const d = new Date(date)
  d.setHours(h ?? 0, m ?? 0, 0, 0)
  return d.toISOString()
}

export function startOfDayIso (date: Date): string {
  const d = new Date(date)
  d.setHours(0, 0, 0, 0)
  return d.toISOString()
}

export function dayAfterIso (date: Date): string {
  return startOfDayIso(addDays(date, 1))
}
