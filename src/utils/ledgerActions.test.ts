import { describe, expect, it } from 'vitest'
import { settlement } from './ledgerActions'

describe('settlement', () => {
  it('adds the mileage to the costs and divides by the participants', () => {
    const s = settlement({ income: 20_000, expense: 100_000 }, { participants: 24, km: 410, rateCents: 30, budget: null })
    expect(s.mileage).toBe(12_300)
    expect(s.cost).toBe(112_300)
    expect(s.balance).toBe(-80_000)
    expect(s.uncovered).toBe(92_300)
    expect(s.perParticipant).toBe(4679)
    expect(s.recommendedFee).toBe(4700)
    expect(s.overBudget).toBeNull()
  })

  it('rounds the recommended fee up to full euros', () => {
    expect(settlement({ income: 0, expense: 10_001 }, { participants: 1, km: null, rateCents: 30, budget: null }).recommendedFee).toBe(10_100)
    expect(settlement({ income: 0, expense: 10_000 }, { participants: 1, km: null, rateCents: 30, budget: null }).recommendedFee).toBe(10_000)
  })

  it('says nothing per head without participants', () => {
    const s = settlement({ income: 0, expense: 5000 }, { participants: null, km: null, rateCents: 30, budget: null })
    expect(s.perParticipant).toBeNull()
    expect(s.recommendedFee).toBeNull()
    expect(settlement({ income: 0, expense: 5000 }, { participants: 0, km: 0, rateCents: 30, budget: null }).recommendedFee).toBeNull()
  })

  it('compares the costs with the budget', () => {
    expect(settlement({ income: 0, expense: 60_000 }, { participants: null, km: 100, rateCents: 30, budget: 60_000 }).overBudget).toBe(3000)
    expect(settlement({ income: 0, expense: 50_000 }, { participants: null, km: null, rateCents: 30, budget: 60_000 }).overBudget).toBe(-10_000)
  })
})
