import { describe, expect, it } from 'vitest'
import { entryAmount, ibanValid, monthsInYear, suggestedCollectionDate } from './fees'

describe('fees', () => {
  it('counts the months a member belongs to in a year', () => {
    expect(monthsInYear(2026, '2015-04-01', null)).toBe(12)
    expect(monthsInYear(2026, '2015-04-01', '2026-10-15')).toBe(9)
    expect(monthsInYear(2026, '2026-03-01', null)).toBe(10)
    expect(monthsInYear(2026, '2026-03-01', '2026-06-30')).toBe(3)
    expect(monthsInYear(2026, '2027-01-01', null)).toBe(0)
    expect(monthsInYear(2026, null, '2025-12-31')).toBe(0)
    expect(monthsInYear(2026, null, null)).toBe(12)
  })

  it('takes the entry\'s own amount, else the year\'s share', () => {
    expect(entryAmount({ months: 12, amount: null }, '40.00')).toBe(40)
    expect(entryAmount({ months: 9, amount: null }, 40)).toBe(30)
    expect(entryAmount({ months: 7, amount: null }, 40)).toBe(23.33)
    expect(entryAmount({ months: 12, amount: '12.50' }, 40)).toBe(12.5)
  })

  it('checks IBANs', () => {
    expect(ibanValid('DE89 3704 0044 0532 0130 00')).toBe(true)
    expect(ibanValid('DE89 3704 0044 0532 0130 01')).toBe(false)
  })

  it('suggests a weekday a week ahead', () => {
    const d = suggestedCollectionDate(new Date('2026-10-21T10:00:00'))
    expect(d.getDay()).not.toBe(0)
    expect(d.getDay()).not.toBe(6)
    expect(d >= new Date('2026-10-28T00:00:00')).toBe(true)
  })
})
