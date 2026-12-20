// The Chronik overview: entries of one year (public.chronik()), filtered, sorted and grouped by month.
import { format, parseISO } from 'date-fns'
import { de } from 'date-fns/locale'

export interface ChronikEntry {
  event_id: string
  title: string
  starts_at: string
  ends_at: string | null
  all_day: boolean
  location: string
  groups: string[]
  calendar_id: string | null
  gallery_id: string | null
  photo_count: number
  cover_path: string | null
  has_report: boolean
  published: boolean
}

export interface ChronikFilter {
  search: string
  /** groups (already including their subgroups); an entry matches when it has one of them; empty = all */
  groups: readonly string[]
  onlyPhotos: boolean
  onlyReports: boolean
  newestFirst: boolean
}

export function filterEntries (entries: ChronikEntry[], f: ChronikFilter): ChronikEntry[] {
  const q = f.search.trim().toLowerCase()
  const groups = new Set(f.groups)
  const out = entries.filter(e =>
    (!q || `${e.title} ${e.location}`.toLowerCase().includes(q))
    && (groups.size === 0 || e.groups.some(g => groups.has(g)))
    && (!f.onlyPhotos || e.photo_count > 0)
    && (!f.onlyReports || e.has_report))
  return out.toSorted((a, b) => (f.newestFirst ? -1 : 1) * a.starts_at.localeCompare(b.starts_at))
}

/** consecutive entries of the same month; the month name is shown once */
export function groupByMonth (entries: ChronikEntry[]): Array<{ month: string, entries: ChronikEntry[] }> {
  const out: Array<{ month: string, entries: ChronikEntry[] }> = []
  for (const e of entries) {
    const month = format(parseISO(e.starts_at), 'LLLL', { locale: de })
    const last = out.at(-1)
    if (last?.month === month) {
      last.entries.push(e)
    } else {
      out.push({ month, entries: [e] })
    }
  }
  return out
}

/** the neighbouring years that have entries: [previous, next] in time (null at the ends) */
export function neighbourYears (years: readonly number[], year: number): [number | null, number | null] {
  const sorted = years.toSorted((a, b) => a - b)
  return [sorted.findLast(y => y < year) ?? null, sorted.find(y => y > year) ?? null]
}
