// Claims on members (yearly fees, participation fees) and the bookings that pay them.
export interface Due {
  kind: 'fee' | 'event'
  ref_id: string
  person_id: string | null
  person_name: string
  label: string
  amount_cents: number
  paid: boolean
  paid_on: string | null
  method: 'sepa' | 'transfer' | 'cash' | null
  entry_id: string | null
  year: number
}

export interface IncomeEntry { id: string, text: string, amount_cents: number, entry_date: string }

export const METHOD_LABEL: Record<string, string> = { sepa: 'Lastschrift', transfer: 'Überweisung', cash: 'bar' }

/** how much of each booking's amount is already tied to claims */
export function assignedByEntry (dues: readonly Due[]): Map<string, number> {
  const sums = new Map<string, number>()
  for (const d of dues) {
    if (d.entry_id) {
      sums.set(d.entry_id, (sums.get(d.entry_id) ?? 0) + d.amount_cents)
    }
  }
  return sums
}

/** the bookings that can pay a claim: enough of their amount is left; an exact match first, then the closest left-over */
export function candidateEntries (entries: readonly IncomeEntry[], due: Pick<Due, 'amount_cents'>, assigned: ReadonlyMap<string, number>): Array<IncomeEntry & { left: number }> {
  return entries
    .map(e => ({ ...e, left: e.amount_cents - (assigned.get(e.id) ?? 0) }))
    .filter(e => e.left >= due.amount_cents)
    .toSorted((a, b) => (a.left - due.amount_cents) - (b.left - due.amount_cents) || b.entry_date.localeCompare(a.entry_date))
}

export const openDues = (dues: readonly Due[]): Due[] => dues.filter(d => !d.paid)
