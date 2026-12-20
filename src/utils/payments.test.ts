import { describe, expect, it } from 'vitest'
import { paymentLine, paymentSummary } from './payments'

describe('payments', () => {
  const row = (status: 'registered' | 'cancelled', paid: boolean, payment_method: 'sepa' | 'transfer' | 'cash' | null = null, paid_on: string | null = null) =>
    ({ status, paid, payment_method, paid_on })

  it('describes a payment', () => {
    expect(paymentLine(row('registered', false))).toBe('offen')
    expect(paymentLine(row('registered', true, 'cash', '2026-06-01'))).toBe('bezahlt · Bar · 01.06.2026')
    expect(paymentLine(row('registered', true, 'sepa'))).toBe('bezahlt · Lastschrift')
    expect(paymentLine(row('registered', true))).toBe('bezahlt')
  })

  it('adds up what is expected, received and open', () => {
    const rows = [row('registered', true, 'cash'), row('registered', true, 'transfer'), row('registered', false), row('cancelled', true)]
    expect(paymentSummary(rows, 45)).toEqual({ count: 3, paid: 2, open: 1, expected: 135, received: 90, missing: 45 })
  })
})
