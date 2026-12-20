import { describe, expect, it } from 'vitest'
import { centsToInput, formatCents, parseCents } from './money'

describe('money', () => {
  it('reads amounts as typed in German', () => {
    expect(parseCents('12,50')).toBe(1250)
    expect(parseCents('1.234,56')).toBe(123_456)
    expect(parseCents('12.5')).toBe(1250)
    expect(parseCents('12')).toBe(1200)
    expect(parseCents('1.234')).toBe(123_400)
    expect(parseCents(' 7,5 € ')).toBe(750)
    expect(parseCents('-3,05')).toBe(-305)
    expect(parseCents('0,1')).toBe(10)
  })

  it('refuses what is no amount', () => {
    expect(parseCents('')).toBeNull()
    expect(parseCents('abc')).toBeNull()
    expect(parseCents('1,234')).toBeNull()
    expect(parseCents('1,2,3')).toBeNull()
  })

  it('never goes through floating point', () => {
    expect(parseCents('0,29')).toBe(29)
    expect(parseCents('1.005,05')).toBe(100_505)
  })

  it('writes cents back', () => {
    expect(centsToInput(123_456)).toBe('1234,56')
    expect(centsToInput(-5)).toBe('-0,05')
    expect(centsToInput(null)).toBe('')
    expect(formatCents(123_456)).toMatch(/1\.234,56\s€/)
  })
})
