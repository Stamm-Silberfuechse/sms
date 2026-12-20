// Helpers of the cash book's bookings (amounts are whole cents).
import type { LedgerEntry } from '@/types/db'
import { parseCents } from './money'

/** "2026-0042"; none while it is a draft */
export function receiptLabel (e: Pick<LedgerEntry, 'year' | 'receipt_no'>): string {
  return e.year && e.receipt_no ? `${e.year}-${String(e.receipt_no).padStart(4, '0')}` : ''
}

/** income positive, expense negative */
export function signedCents (e: Pick<LedgerEntry, 'direction' | 'amount_cents'>): number {
  return e.direction === 'in' ? e.amount_cents : -e.amount_cents
}

/** what is left of the total after the splits (0: they add up) */
export function remainingCents (total: number, parts: readonly (number | null)[]): number {
  return total - parts.reduce<number>((sum, p) => sum + (p ?? 0), 0)
}

/** a reversal can be made of a booked entry that is not itself a reversal */
export function canReverse (e: Pick<LedgerEntry, 'status' | 'reverses_id'>): boolean {
  return e.status === 'booked' && !e.reverses_id
}

/** the limit from the organization settings (whole cents), or null when no second signature is needed */
export function approvalLimitCents (settings: { ledger?: { approval_limit_cents?: number } } | null | undefined): number | null {
  const limit = settings?.ledger?.approval_limit_cents
  return typeof limit === 'number' && limit > 0 ? limit : null
}

/** a booking of this total waits for a second person */
export function needsApproval (limit: number | null, totalCents: number): boolean {
  return limit !== null && totalCents >= limit
}

/** the filters of the bookings list (empty = no filter) */
export interface EntryFilters {
  from: string
  to: string
  accountId: string | null
  categoryId: string | null
  actionId: string | null
  groupId: string | null
  /** euros as typed, compared with the total of the booking */
  min: string
  max: string
  receipt: 'all' | 'with' | 'without'
  /** the search field sets null when it is cleared */
  text: string | null
}

export function emptyFilters (): EntryFilters {
  return {
    from: '', to: '', accountId: null, categoryId: null, actionId: null, groupId: null, min: '', max: '', receipt: 'all', text: '',
  }
}

export function activeFilterCount (f: EntryFilters): number {
  return [f.from, f.to, f.accountId, f.categoryId, f.actionId, f.groupId, f.min.trim(), f.max.trim(), f.receipt === 'all' ? '' : f.receipt, (f.text ?? '').trim()].filter(Boolean).length
}

/** the bookings that match all filters; category, action and group match when any split has them */
export function filterEntries (entries: readonly LedgerEntry[], f: EntryFilters): LedgerEntry[] {
  const min = f.min.trim() ? parseCents(f.min) : null
  const max = f.max.trim() ? parseCents(f.max) : null
  const q = (f.text ?? '').trim().toLowerCase()
  return entries.filter(e => {
    const parts = e.ledger_splits ?? []
    return (!f.from || e.entry_date >= f.from)
      && (!f.to || e.entry_date <= f.to)
      && (!f.accountId || e.account_id === f.accountId)
      && (!f.categoryId || parts.some(s => s.category_id === f.categoryId))
      && (!f.actionId || parts.some(s => s.action_id === f.actionId))
      && (!f.groupId || parts.some(s => s.group_id === f.groupId))
      && (min === null || e.amount_cents >= min)
      && (max === null || e.amount_cents <= max)
      && (f.receipt === 'all' || ((e.ledger_receipts?.length ?? 0) > 0) === (f.receipt === 'with'))
      && (!q || e.text.toLowerCase().includes(q) || receiptLabel(e).includes(q))
  })
}

/** note and coin values in cents, for the cash count */
export const DENOMINATIONS = [50_000, 20_000, 10_000, 5000, 2000, 1000, 500, 200, 100, 50, 20, 10, 5, 2, 1] as const

/** what the counted notes and coins add up to, in cents */
export function countTotal (counts: Record<string, number | null | undefined>): number {
  return Object.entries(counts).reduce((sum, [value, n]) => sum + Number(value) * Math.max(0, Math.trunc(Number(n) || 0)), 0)
}

export const PERIODS = [
  { title: 'monatlich', value: 'monthly' },
  { title: 'vierteljährlich', value: 'quarterly' },
  { title: 'jährlich', value: 'yearly' },
] as const

export const periodLabel = (period: string): string => PERIODS.find(p => p.value === period)?.title ?? period

/** a template is due on or before the given day (ISO dates compare as text) */
export function isDue (t: { active: boolean, next_due: string }, today: string): boolean {
  return t.active && t.next_due <= today
}
