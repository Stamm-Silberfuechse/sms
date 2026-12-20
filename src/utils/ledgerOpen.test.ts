import { describe, expect, it } from 'vitest'
import { openPoints, openTotal } from './ledgerOpen'

describe('open points', () => {
  it('shows a card for every key the database reports, in a fixed order', () => {
    const points = openPoints({ drafts: 2, no_receipt: '3', pending_approval: 0 })
    expect(points.map(p => p.key)).toEqual(['pending_approval', 'no_receipt', 'drafts'])
    expect(points.map(p => p.count)).toEqual([0, 3, 2])
  })

  it('leaves out what is not built yet and counts the rest together', () => {
    expect(openPoints({ no_receipt: 1 }).some(p => p.key === 'claims_open')).toBe(false)
    expect(openTotal(openPoints({ drafts: 2, no_receipt: 3, pending_approval: 1 }))).toBe(6)
    expect(openPoints(null)).toEqual([])
  })

  it('leads to the bookings with the right preset', () => {
    const noReceipt = openPoints({ no_receipt: 1 })[0]!
    expect(noReceipt.query).toEqual({ tab: 'entries', status: 'booked', receipt: 'without' })
  })
})
