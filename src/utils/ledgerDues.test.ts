import { describe, expect, it } from 'vitest'
import { assignedByEntry, candidateEntries, type Due, openDues } from './ledgerDues'

const due = (over: Partial<Due>): Due => ({ kind: 'fee', ref_id: 'r', person_id: 'p', person_name: 'Anna', label: 'Beitrag 2026', amount_cents: 12_000, paid: false, paid_on: null, method: null, entry_id: null, year: 2026, ...over })

describe('dues', () => {
  it('sums what is tied to each booking', () => {
    const sums = assignedByEntry([due({ entry_id: 'e1', paid: true }), due({ entry_id: 'e1', paid: true, amount_cents: 2500 }), due({ entry_id: 'e2', paid: true }), due({})])
    expect(sums.get('e1')).toBe(14_500)
    expect(sums.get('e2')).toBe(12_000)
    expect(sums.size).toBe(2)
  })

  it('offers bookings with enough left, the best match first', () => {
    const entries = [
      { id: 'big', text: 'Sammelüberweisung', amount_cents: 50_000, entry_date: '2026-03-01' },
      { id: 'exact', text: 'Überweisung Beispiel', amount_cents: 12_000, entry_date: '2026-03-02' },
      { id: 'small', text: 'Zu wenig', amount_cents: 5000, entry_date: '2026-03-03' },
      { id: 'used', text: 'Schon verteilt', amount_cents: 14_000, entry_date: '2026-03-04' },
    ]
    const list = candidateEntries(entries, { amount_cents: 12_000 }, new Map([['used', 10_000]]))
    expect(list.map(e => e.id)).toEqual(['exact', 'big'])
    expect(list[1]!.left).toBe(50_000)
  })

  it('knows the open ones', () => {
    expect(openDues([due({}), due({ paid: true })])).toHaveLength(1)
  })
})
