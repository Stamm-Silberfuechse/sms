import { describe, expect, it } from 'vitest'
import { isRecent, isRunning, photoLayout } from './feed'

describe('photoLayout', () => {
  it('picks a layout by the number of photos', () => {
    expect(photoLayout(0).kind).toBe('none')
    expect(photoLayout(1)).toEqual({ shown: 1, more: 0, kind: 'single' })
    expect(photoLayout(2).kind).toBe('pair')
    expect(photoLayout(3).kind).toBe('trio')
    expect(photoLayout(4)).toEqual({ shown: 4, more: 0, kind: 'quad' })
    expect(photoLayout(9)).toEqual({ shown: 4, more: 5, kind: 'quad' })
  })
})

describe('isRunning / isRecent', () => {
  const event = { starts_at: '2026-07-10T08:00:00Z', ends_at: '2026-07-12T12:00:00Z' }
  it('runs from the start to a day after the end', () => {
    expect(isRunning(event, new Date('2026-07-09T12:00:00Z'))).toBe(false)
    expect(isRunning(event, new Date('2026-07-11T12:00:00Z'))).toBe(true)
    expect(isRunning(event, new Date('2026-07-13T10:00:00Z'))).toBe(true)
    expect(isRunning(event, new Date('2026-07-14T10:00:00Z'))).toBe(false)
  })
  it('is recent for three days after the end', () => {
    expect(isRecent(event, 3, new Date('2026-07-14T10:00:00Z'))).toBe(true)
    expect(isRecent(event, 3, new Date('2026-07-16T10:00:00Z'))).toBe(false)
    expect(isRecent(event, 3, new Date('2026-07-09T10:00:00Z'))).toBe(false)
  })
})
