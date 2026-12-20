import { describe, expect, it } from 'vitest'
import { budgetRows, budgetTotals } from './ledgerBudget'

const line = (id: string, category: string, group: string | null, planned: number, direction: 'in' | 'out' = 'out') => ({ id, category_id: category, group_id: group, direction, planned_cents: planned, note: '' })
const act = (category: string, group: string | null, cents: number, direction: 'in' | 'out' = 'out') => ({ category_id: category, group_id: group, direction, actual_cents: cents })

describe('budget rows', () => {
  it('compares a category line with everything booked in the category', () => {
    const [r] = budgetRows([line('1', 'mat', null, 50_000)], [act('mat', 'pfadis', 12_000), act('mat', null, 8000)], [])
    expect(r!.actual).toBe(20_000)
    expect(r!.delta).toBe(30_000)
    expect(r!.percent).toBe(40)
  })

  it('compares a group line with that group only', () => {
    const rows = budgetRows([line('1', 'mat', 'pfadis', 20_000)], [act('mat', 'pfadis', 12_000), act('mat', null, 8000)], [])
    expect(rows[0]!.actual).toBe(12_000)
    // what the group line does not cover shows as a row without a plan
    expect(rows[1]).toMatchObject({ line: null, planned: 0, actual: 8000, delta: -8000, percent: null })
  })

  it('counts income the other way round: over the plan is good', () => {
    const [r] = budgetRows([line('1', 'zusch', null, 10_000, 'in')], [act('zusch', null, 12_500, 'in')], [])
    expect(r!.delta).toBe(2500)
    expect(r!.percent).toBe(125)
  })

  it('shows what was booked where nothing is planned, and last year as a guide', () => {
    const rows = budgetRows([], [act('fahrt', null, 3000)], [act('fahrt', null, 2000), act('porto', null, 500)])
    expect(rows.map(r => [r.category_id, r.actual, r.previous])).toEqual([['fahrt', 3000, 2000], ['porto', 0, 500]])
  })

  it('totals the whole-category lines and does not count a group line twice', () => {
    const rows = budgetRows(
      [line('1', 'mat', null, 50_000), line('2', 'mat', 'pfadis', 20_000), line('3', 'zusch', null, 10_000, 'in')],
      [act('mat', 'pfadis', 12_000), act('mat', null, 8000), act('zusch', null, 12_500, 'in')], [],
    )
    expect(budgetTotals(rows)).toEqual({ plannedIn: 10_000, actualIn: 12_500, plannedOut: 50_000, actualOut: 20_000 })
  })
})
