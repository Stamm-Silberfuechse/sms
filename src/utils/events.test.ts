import { describe, expect, it } from 'vitest'
import { combine, dayAfterIso, formatRange, lastDay, startOfDayIso } from './events'

describe('event dates', () => {
  it('all-day events store the exclusive end; the last day is the day before', () => {
    const e = { starts_at: startOfDayIso(new Date(2027, 4, 14)), ends_at: dayAfterIso(new Date(2027, 4, 17)), all_day: true }
    expect(lastDay(e).getDate()).toBe(17)
    expect(formatRange(e)).toBe('Fr, 14. – Mo, 17. Mai 2027')
  })

  it('names both months only when they differ', () => {
    const range = (from: Date, to: Date) => formatRange({ starts_at: startOfDayIso(from), ends_at: dayAfterIso(to), all_day: true })
    expect(range(new Date(2027, 11, 30), new Date(2028, 0, 2))).toBe('Do, 30. Dezember 2027 – So, 2. Januar 2028')
    expect(range(new Date(2027, 4, 30), new Date(2027, 5, 2))).toBe('So, 30. Mai 2027 – Mi, 2. Juni 2027')
  })

  it('one all-day date', () => {
    const e = { starts_at: startOfDayIso(new Date(2027, 4, 14)), ends_at: dayAfterIso(new Date(2027, 4, 14)), all_day: true }
    expect(formatRange(e)).toBe('Fr, 14. Mai 2027')
  })

  it('timed events on one day show start and end time', () => {
    const day = new Date(2027, 4, 14)
    expect(formatRange({ starts_at: combine(day, '18:00'), ends_at: combine(day, '20:30'), all_day: false }))
      .toBe('Fr, 14. Mai 2027, 18:00–20:30')
  })

  it('timed events over several days also name the month once', () => {
    expect(formatRange({ starts_at: combine(new Date(2027, 4, 14), '18:00'), ends_at: combine(new Date(2027, 4, 16), '12:00'), all_day: false }))
      .toBe('Fr, 14., 18:00 – So, 16. Mai 2027, 12:00')
  })
})
