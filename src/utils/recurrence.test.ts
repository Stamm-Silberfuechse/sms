import { describe, expect, it } from 'vitest'
import { freqLabel, MAX_OCCURRENCES, nthWeekday, occurrences } from './recurrence'

const d = (s: string) => new Date(s)
const days = (list: Date[]) => list.map(x => `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`)

describe('occurrences', () => {
  it('weekly until a date, inclusive, same time of day', () => {
    const list = occurrences(d('2026-10-20T18:00:00'), { freq: 'weekly', until: '2026-11-10' })
    expect(days(list)).toEqual(['2026-10-20', '2026-10-27', '2026-11-03', '2026-11-10'])
    expect(list.every(x => x.getHours() === 18 && x.getMinutes() === 0)).toBe(true)
  })

  it('keeps the local time across the change to winter time', () => {
    const list = occurrences(d('2026-10-20T18:30:00'), { freq: 'weekly', count: 3 })
    expect(list.map(x => `${x.getHours()}:${x.getMinutes()}`)).toEqual(['18:30', '18:30', '18:30'])
  })

  it('every two weeks', () => {
    expect(days(occurrences(d('2026-01-05T10:00:00'), { freq: 'biweekly', count: 3 }))).toEqual(['2026-01-05', '2026-01-19', '2026-02-02'])
  })

  it('monthly on the 31st skips months without that day', () => {
    expect(days(occurrences(d('2026-01-31T10:00:00'), { freq: 'monthly', until: '2026-06-30' })))
      .toEqual(['2026-01-31', '2026-03-31', '2026-05-31'])
  })

  it('monthly on the n-th weekday', () => {
    // 2026-10-13 is the second Tuesday
    expect(nthWeekday(d('2026-10-13T00:00:00'))).toBe(2)
    expect(days(occurrences(d('2026-10-13T19:00:00'), { freq: 'monthly_weekday', count: 3 })))
      .toEqual(['2026-10-13', '2026-11-10', '2026-12-08'])
  })

  it('monthly on the last weekday', () => {
    // 2026-10-30 is the last Friday of October
    expect(nthWeekday(d('2026-10-30T00:00:00'))).toBe(5)
    expect(days(occurrences(d('2026-10-30T19:00:00'), { freq: 'monthly_weekday', count: 3 })))
      .toEqual(['2026-10-30', '2026-11-27', '2026-12-25'])
  })

  it('never more than the maximum', () => {
    expect(occurrences(d('2026-01-01T10:00:00'), { freq: 'weekly', until: '2040-01-01' })).toHaveLength(MAX_OCCURRENCES)
  })

  it('describes the rule in German', () => {
    expect(freqLabel('monthly_weekday', d('2026-10-13T00:00:00'))).toBe('Jeden Monat am zweiten Dienstag')
    expect(freqLabel('weekly', d('2026-10-13T00:00:00'))).toBe('Jede Woche am Dienstag')
  })
})
