import type { Permission } from '@/types/db'
import { describe, expect, it } from 'vitest'
import { tourSteps } from './tour'

function session (permissions: Permission[] = [], extra: { isLeader?: boolean, persons?: unknown[] } = {}) {
  return {
    can: (p: Permission) => permissions.includes(p) || permissions.includes('all'),
    isLeader: extra.isLeader ?? false,
    persons: extra.persons ?? [],
  }
}
const ids = (steps: Array<{ id: string }>) => steps.map(s => s.id)

describe('tour', () => {
  it('starts with a welcome and ends with the farewell', () => {
    const steps = tourSteps(session())
    expect(steps[0]!.id).toBe('welcome')
    expect(steps.at(-1)!.id).toBe('done')
  })

  it('shows a parent the family and the calendar, but no Kassenbuch, mails or administration', () => {
    const steps = ids(tourSteps(session([], { persons: [{}] })))
    expect(steps).toContain('account')
    expect(steps).toContain('calendar')
    expect(steps).not.toContain('ledger')
    expect(steps).not.toContain('mails')
    expect(steps).not.toContain('admin')
  })

  it('adds the steps of every role', () => {
    const steps = ids(tourSteps(session(['fees.read', 'mails.read', 'org.admin'])))
    expect(steps).toEqual(expect.arrayContaining(['ledger', 'mails', 'admin']))
  })

  it('points the navigation steps at the drawer and the others at nothing in it', () => {
    const steps = tourSteps(session(['all']))
    expect(steps.find(s => s.id === 'calendar')).toMatchObject({ target: '[data-tour="calendar"]', drawer: true })
    expect(steps.find(s => s.id === 'welcome')!.target).toBeUndefined()
  })

  it('has unique step ids', () => {
    const steps = ids(tourSteps(session(['all'], { isLeader: true, persons: [{}] })))
    expect(new Set(steps).size).toBe(steps.length)
  })
})
