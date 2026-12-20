// The budget (Haushaltsplan): plan lines per category and group against what was booked.
export interface BudgetLine { id: string, category_id: string, group_id: string | null, direction: 'in' | 'out', planned_cents: number, note: string }
export interface Actual { category_id: string | null, group_id: string | null, direction: 'in' | 'out', actual_cents: number }

export interface BudgetRow {
  key: string
  line: BudgetLine | null
  category_id: string | null
  group_id: string | null
  direction: 'in' | 'out'
  planned: number
  actual: number
  /** last year's actual in the same place */
  previous: number
  /** positive is good: expenses under the plan, income over it */
  delta: number
  /** actual as a share of the plan, in percent; null without a plan */
  percent: number | null
}

const sum = (list: readonly Actual[]) => list.reduce((n, a) => n + Number(a.actual_cents), 0)

/** what a plan line covers: the whole category (no group), or the group within the category */
function covered (actuals: readonly Actual[], category: string | null, group: string | null, direction: string): Actual[] {
  return actuals.filter(a => a.category_id === category && a.direction === direction && (group === null || a.group_id === group))
}

/** the rows of the comparison: every plan line, then the places where something was booked that has no plan */
export function budgetRows (lines: readonly BudgetLine[], actuals: readonly Actual[], previous: readonly Actual[]): BudgetRow[] {
  const row = (line: BudgetLine | null, category: string | null, group: string | null, direction: 'in' | 'out', actual: number, prev: number): BudgetRow => {
    const planned = line?.planned_cents ?? 0
    return {
      key: line?.id ?? `${category}|${group}|${direction}`, line, category_id: category, group_id: group, direction, planned, actual, previous: prev,
      delta: direction === 'out' ? planned - actual : actual - planned,
      percent: planned > 0 ? Math.round(actual / planned * 100) : null,
    }
  }
  const rows = lines.map(l => row(l, l.category_id, l.group_id, l.direction,
    sum(covered(actuals, l.category_id, l.group_id, l.direction)), sum(covered(previous, l.category_id, l.group_id, l.direction))))

  // booked where nothing is planned for the whole category: what the group lines do not cover
  const places = new Map<string, { category: string | null, direction: 'in' | 'out' }>()
  for (const a of [...actuals, ...previous]) {
    places.set(`${a.category_id}|${a.direction}`, { category: a.category_id, direction: a.direction })
  }
  for (const { category, direction } of places.values()) {
    if (lines.some(l => l.category_id === category && l.group_id === null && l.direction === direction)) {
      continue
    }
    const groupLines = lines.filter(l => l.category_id === category && l.group_id !== null && l.direction === direction)
    const rest = (list: readonly Actual[]) => sum(covered(list, category, null, direction)) - groupLines.reduce((n, l) => n + sum(covered(list, category, l.group_id, direction)), 0)
    const [actual, prev] = [rest(actuals), rest(previous)]
    if (actual !== 0 || prev !== 0) {
      rows.push(row(null, category, null, direction, actual, prev))
    }
  }
  return rows
}

export interface BudgetTotals { plannedIn: number, actualIn: number, plannedOut: number, actualOut: number }

/** the totals of the whole plan: only rows for the whole category count (group lines lie inside them) unless a category has only group lines */
export function budgetTotals (rows: readonly BudgetRow[]): BudgetTotals {
  const totals = { plannedIn: 0, actualIn: 0, plannedOut: 0, actualOut: 0 }
  for (const r of rows) {
    const key = r.direction === 'in' ? 'In' : 'Out'
    const hasWhole = rows.some(o => o.category_id === r.category_id && o.direction === r.direction && o.group_id === null)
    if (r.group_id === null || !hasWhole) {
      totals[`planned${key}`] += r.planned
      totals[`actual${key}`] += r.actual
    }
  }
  return totals
}
