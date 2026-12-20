// The sums and the trip settlement of an action (all money in whole cents).
export interface ActionSums {
  /** booked income and expenses (splits assigned to the action) */
  income: number
  expense: number
}

export interface Settlement {
  /** kilometres × rate: not booked yet, added to the costs */
  mileage: number
  /** expenses + mileage */
  cost: number
  /** income - expenses (what the books say) */
  balance: number
  /** costs not yet covered by income (negative: more income than costs) */
  uncovered: number
  /** costs per participant, rounded to the cent; null without participants */
  perParticipant: number | null
  /** the fee that covers the costs, rounded up to full euros; null without participants */
  recommendedFee: number | null
  /** costs - budget: positive means over budget; null without budget */
  overBudget: number | null
}

export function settlement (sums: ActionSums, opts: { participants: number | null, km: number | null, rateCents: number, budget: number | null }): Settlement {
  const mileage = Math.max(0, opts.km ?? 0) * Math.max(0, opts.rateCents)
  const cost = sums.expense + mileage
  const n = opts.participants && opts.participants > 0 ? opts.participants : null
  return {
    mileage,
    cost,
    balance: sums.income - sums.expense,
    uncovered: cost - sums.income,
    perParticipant: n ? Math.round(cost / n) : null,
    recommendedFee: n ? Math.ceil(cost / n / 100) * 100 : null,
    overBudget: opts.budget === null ? null : cost - opts.budget,
  }
}
