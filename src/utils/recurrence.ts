// Dates of a recurring event. The first date is the event itself; at most MAX dates.
import { addMonths, addWeeks, getDate, getDay, isAfter, setDate, startOfMonth } from 'date-fns'

export type Freq = 'weekly' | 'biweekly' | 'monthly' | 'monthly_weekday'

export interface Rule {
  freq: Freq
  /** last possible day (inclusive) */
  until?: string | null
  count?: number | null
}

export const MAX_OCCURRENCES = 120

/** which weekday occurrence of the month a date is: 1..4, or 5 for "last" */
export function nthWeekday (date: Date): number {
  const n = Math.ceil(getDate(date) / 7)
  return Math.min(n, 5)
}

/** the n-th weekday (0 = Sunday) of the month containing `month`; n = 5 means the last one */
function nthWeekdayOfMonth (month: Date, weekday: number, n: number): Date {
  const first = startOfMonth(month)
  const offset = (weekday - getDay(first) + 7) % 7
  let day = 1 + offset + (n - 1) * 7
  if (n === 5) {
    const days = new Date(first.getFullYear(), first.getMonth() + 1, 0).getDate()
    day = 1 + offset + 28 <= days ? 1 + offset + 28 : 1 + offset + 21
  }
  return setDate(first, day)
}

/** start dates (same time of day as `start`) */
export function occurrences (start: Date, rule: Rule): Date[] {
  const until = rule.until ? new Date(`${rule.until}T23:59:59`) : null
  const limit = Math.min(rule.count ?? MAX_OCCURRENCES, MAX_OCCURRENCES)
  const out: Date[] = []
  const time = (d: Date) => {
    const x = new Date(d)
    x.setHours(start.getHours(), start.getMinutes(), 0, 0)
    return x
  }
  for (let i = 0; out.length < limit && i < limit * 2; i++) {
    let d: Date
    switch (rule.freq) {
      case 'weekly': {
        d = addWeeks(start, i)
        break
      }
      case 'biweekly': {
        d = addWeeks(start, i * 2)
        break
      }
      case 'monthly': {
        d = addMonths(start, i)
        // months without that day (31st) are skipped, not moved
        if (getDate(d) !== getDate(start)) {
          continue
        }
        break
      }
      case 'monthly_weekday': {
        d = time(nthWeekdayOfMonth(addMonths(start, i), getDay(start), nthWeekday(start)))
        break
      }
    }
    if (until && isAfter(d, until)) {
      break
    }
    out.push(d)
  }
  return out
}

const WEEKDAYS = ['Sonntag', 'Montag', 'Dienstag', 'Mittwoch', 'Donnerstag', 'Freitag', 'Samstag']
const NTH = ['', 'ersten', 'zweiten', 'dritten', 'vierten', 'letzten']

export function freqLabel (freq: Freq, start: Date): string {
  switch (freq) {
    case 'weekly': {
      return `Jede Woche am ${WEEKDAYS[getDay(start)]}`
    }
    case 'biweekly': {
      return `Alle 2 Wochen am ${WEEKDAYS[getDay(start)]}`
    }
    case 'monthly': {
      return `Jeden Monat am ${getDate(start)}.`
    }
    case 'monthly_weekday': {
      return `Jeden Monat am ${NTH[nthWeekday(start)]} ${WEEKDAYS[getDay(start)]}`
    }
  }
}
