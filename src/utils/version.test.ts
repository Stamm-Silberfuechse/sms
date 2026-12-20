import { describe, expect, it } from 'vitest'
import { versionDate, versionLabel } from './version'

describe('version', () => {
  it('is the date plus the iteration of the day', () => {
    expect(versionLabel({ base: '2026.10.22', build: '3' })).toBe('2026.10.22+3')
    expect(versionLabel({ base: '0.0.0', build: '' })).toBe('0.0.0')
  })

  it('reads the date of a version', () => {
    expect(versionDate('2026.10.22')?.getDate()).toBe(22)
    expect(versionDate('2026.1.5')?.getMonth()).toBe(0)
    expect(versionDate('0.0.0')).toBeNull()
  })
})
