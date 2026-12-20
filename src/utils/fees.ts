// Yearly fees: how many months a member pays in a year (from joining and leaving), amounts, IBAN check (the bank
// details themselves are encrypted; sms-api reports what is missing for a debit).
import { addDays, isWeekend } from 'date-fns'

export interface FeeYear { organization_id: string, year: number, amount: number | string, reference: string, note: string }
export interface FeeEntry {
  id: string
  organization_id: string
  year: number
  person_id: string
  months: number
  amount: number | string | null
  note: string
  sepa_run_id: string | null
  collected_at: string | null
}
/** a member in the fee table of a year */
export interface FeeRow {
  id: string
  name: string
  first_name: string
  groups: string
  period: string
  problem: string
  /** months from joining/leaving */
  suggested: number
  entry: FeeEntry | null
  amount: number
}

/**
 * months of a year the member belongs to: from the month they joined, up to the month before they left
 * (left in October: January to September, 9 months)
 */
export function monthsInYear (year: number, since: string | null | undefined, until: string | null | undefined): number {
  const [sy, sm] = since ? since.split('-').map(Number) as [number, number] : [0, 0]
  const [uy, um] = until ? until.split('-').map(Number) as [number, number] : [9999, 0]
  if (sy > year || uy < year) {
    return 0
  }
  const first = sy === year ? sm : 1
  const last = uy === year ? um - 1 : 12
  return Math.max(0, last - first + 1)
}

/** the amount of an entry in euros: its own, or the year's amount for its months */
export function entryAmount (entry: Pick<FeeEntry, 'months' | 'amount'>, yearAmount: number | string): number {
  const own = entry.amount === null || entry.amount === '' ? null : Number(entry.amount)
  return own ?? Math.round(Number(yearAmount) * entry.months / 12 * 100) / 100
}

/** ISO 13616 mod-97 check (as sepa/sepa_build.py does) */
export function ibanValid (raw: string | null | undefined): boolean {
  const iban = (raw ?? '').replace(/\s+/g, '').toUpperCase()
  if (iban.length < 15 || !/^[A-Z]{2}[0-9A-Z]+$/.test(iban)) {
    return false
  }
  const digits = [...iban.slice(4) + iban.slice(0, 4)].map(c => Number.parseInt(c, 36).toString()).join('')
  let rest = 0
  for (const d of digits) {
    rest = (rest * 10 + Number(d)) % 97
  }
  return rest === 1
}

/** the first weekday at least `days` days from now (banks want a few days ahead and no weekend) */
export function suggestedCollectionDate (from = new Date(), days = 7): Date {
  let d = addDays(from, days)
  while (isWeekend(d)) {
    d = addDays(d, 1)
  }
  return d
}

export const euro = (n: number) => new Intl.NumberFormat('de-DE', { style: 'currency', currency: 'EUR' }).format(n)
