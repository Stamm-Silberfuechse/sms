import { describe, expect, it } from 'vitest'
import { type Report, reportSheets } from './ledgerReport'

const report: Report = {
  year: 2026, organization: 'Stamm', generated_at: '2026-12-31T00:00:00Z', closed: true,
  summary: { start_cents: 98_000, opened_cents: 5000, income_cents: 20_000, expense_cents: 6000, end_cents: 117_000, prev_income_cents: 1000, prev_expense_cents: 2000, prev_end_cents: 98_000 },
  accounts: [{ id: 'a', name: 'Giro', kind: 'bank', start_cents: 98_000, opened_cents: 0, income_cents: 20_000, expense_cents: 6000, transfer_cents: -3000, end_cents: 109_000 }],
  months: Array.from({ length: 12 }, (_, i) => ({ month: i + 1, balance_cents: 100_000 + i })),
  actions: [{ id: 'x', name: 'Lager', starts_on: null, ends_on: null, budget_cents: null, participants: 20, km: 100, km_rate_cents: 30, income_cents: 0, expense_cents: 6000 }],
  categories: [], groups: [{ id: null, name: null, income_cents: 100, expense_cents: 0, prev_income_cents: 0, prev_expense_cents: 0 }],
  budget: [{ id: 'b', category: 'Material', direction: 'out', grp: null, planned_cents: 5000, actual_cents: 6000 }],
  cash_counts: [],
  open: { drafts: 0, pending: 0, no_receipt: 1, statements_unreviewed: 0 },
  entries: [{ id: 'e', year: 2026, receipt_no: 7, entry_date: '2026-03-01', status: 'booked', kind: 'entry', direction: 'out', amount_cents: 6000, text: 'Zelt', account: 'Giro', assignment: 'Material', receipts: ['a.pdf', 'b.jpg'] }],
}

describe('report sheets', () => {
  const by = (name: string) => reportSheets(report).find(s => s.sheet === name)!

  it('has a sheet for every section', () => {
    expect(reportSheets(report).map(s => s.sheet)).toEqual(['Übersicht', 'Konten', 'Verlauf', 'Aktionen', 'Kategorien', 'Stufen', 'Haushaltsplan', 'Kassenstürze', 'Buchungen'])
  })

  it('writes money in euros and the result as income minus expenses', () => {
    expect(by('Übersicht').rows[4]).toEqual(['Ergebnis', 140, 0 - 10])
    expect(by('Übersicht').rows[5]![1]).toBe(1170)
  })

  it('names the months and the groups without one', () => {
    expect(by('Verlauf').rows[0]).toEqual(['Januar', 1000])
    expect(by('Stufen').rows[0]![0]).toBe('Ohne Stufe/Gruppe')
  })

  it('computes cost per participant with the mileage, and the budget difference by direction', () => {
    expect(by('Aktionen').rows[0]).toEqual(['Lager', 0, 60, -60, 20, 4.5, null])
    expect(by('Haushaltsplan').rows[0]).toEqual(['Material', 'Ausgaben', '', 50, 60, -10])
  })

  it('lists the bookings with their receipt number and files', () => {
    expect(by('Buchungen').rows[0]).toEqual(['2026-0007', '2026-03-01', 'Giro', 'Zelt', 'Material', null, 60, 'a.pdf, b.jpg'])
  })
})
