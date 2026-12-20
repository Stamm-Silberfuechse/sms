import type { LedgerEntry } from '@/types/db'
import { describe, expect, it } from 'vitest'
import { activeFilterCount, approvalLimitCents, canReverse, countTotal, emptyFilters, filterEntries, isDue, needsApproval, periodLabel, receiptLabel, remainingCents, signedCents } from './ledger'

describe('ledger', () => {
  it('writes receipt numbers with the year', () => {
    expect(receiptLabel({ year: 2026, receipt_no: 42 })).toBe('2026-0042')
    expect(receiptLabel({ year: null, receipt_no: null })).toBe('')
  })

  it('signs the amount by direction', () => {
    expect(signedCents({ direction: 'in', amount_cents: 500 })).toBe(500)
    expect(signedCents({ direction: 'out', amount_cents: 500 })).toBe(-500)
  })

  it('computes what is left to split', () => {
    expect(remainingCents(9000, [6000, 3000])).toBe(0)
    expect(remainingCents(9000, [6000, null])).toBe(3000)
    expect(remainingCents(9000, [6000, 4000])).toBe(-1000)
  })

  it('reverses only booked entries that are no reversal', () => {
    expect(canReverse({ status: 'booked', reverses_id: null })).toBe(true)
    expect(canReverse({ status: 'booked', reverses_id: 'x' })).toBe(false)
    expect(canReverse({ status: 'reversed', reverses_id: null })).toBe(false)
    expect(canReverse({ status: 'draft', reverses_id: null })).toBe(false)
  })

  it('reads the approval limit and decides on the total', () => {
    expect(approvalLimitCents({ ledger: { approval_limit_cents: 25_000 } })).toBe(25_000)
    expect(approvalLimitCents({})).toBeNull()
    expect(approvalLimitCents(null)).toBeNull()
    expect(approvalLimitCents({ ledger: { approval_limit_cents: 0 } })).toBeNull()
    expect(needsApproval(25_000, 25_000)).toBe(true)
    expect(needsApproval(25_000, 24_999)).toBe(false)
    expect(needsApproval(null, 1_000_000)).toBe(false)
  })
})

function entry (over: Partial<LedgerEntry>): LedgerEntry {
  return {
    id: 'e', organization_id: 'o', kind: 'entry', account_id: 'giro', entry_date: '2026-03-05', direction: 'out', amount_cents: 5000, text: 'Material', status: 'booked',
    year: 2026, receipt_no: 1, reverses_id: null, transfer_id: null, booked_at: null, submitted_by: null, submitted_at: null, approved_by: null, reject_note: '',
    ledger_splits: [{ id: 's', organization_id: 'o', entry_id: 'e', category_id: 'mat', action_id: 'lager', group_id: null, amount_cents: 5000, note: '' }],
    ledger_receipts: [], ...over,
  }
}

describe('filterEntries', () => {
  const list = [
    entry({ id: '1' }),
    entry({ id: '2', entry_date: '2026-04-01', account_id: 'bar', amount_cents: 20_000, text: 'Zuschuss', ledger_receipts: [{ id: 'r' }], ledger_splits: [] }),
  ]
  const ids = (f: Partial<ReturnType<typeof emptyFilters>>) => filterEntries(list, { ...emptyFilters(), ...f }).map(e => e.id)

  it('keeps everything without filters', () => {
    expect(ids({})).toEqual(['1', '2'])
    expect(activeFilterCount(emptyFilters())).toBe(0)
  })

  it('filters by period, account, amount and text', () => {
    expect(ids({ from: '2026-04-01' })).toEqual(['2'])
    expect(ids({ to: '2026-03-31' })).toEqual(['1'])
    expect(ids({ accountId: 'bar' })).toEqual(['2'])
    expect(ids({ min: '100' })).toEqual(['2'])
    expect(ids({ max: '50,00' })).toEqual(['1'])
    expect(ids({ text: 'zusch' })).toEqual(['2'])
    expect(ids({ text: null })).toEqual(['1', '2'])
  })

  it('filters by what the splits are assigned to', () => {
    expect(ids({ categoryId: 'mat' })).toEqual(['1'])
    expect(ids({ actionId: 'lager' })).toEqual(['1'])
    expect(ids({ groupId: 'x' })).toEqual([])
  })

  it('filters by receipt', () => {
    expect(ids({ receipt: 'with' })).toEqual(['2'])
    expect(ids({ receipt: 'without' })).toEqual(['1'])
    expect(activeFilterCount({ ...emptyFilters(), receipt: 'with', text: 'a' })).toBe(2)
  })
})

describe('cash count', () => {
  it('adds up notes and coins in cents', () => {
    expect(countTotal({ 5000: 2, 100: 7, 5: 1 })).toBe(10_705)
    expect(countTotal({ 1000: null, 50: -3 })).toBe(0)
    expect(countTotal({})).toBe(0)
  })
})

describe('templates', () => {
  it('knows when a template is due', () => {
    expect(isDue({ active: true, next_due: '2026-11-24' }, '2026-11-24')).toBe(true)
    expect(isDue({ active: true, next_due: '2026-11-25' }, '2026-11-24')).toBe(false)
    expect(isDue({ active: false, next_due: '2026-01-01' }, '2026-11-24')).toBe(false)
    expect(periodLabel('quarterly')).toBe('vierteljährlich')
  })
})
