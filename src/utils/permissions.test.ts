import { describe, expect, it } from 'vitest'
import { AREAS, describePermissions, levelOf, withLevel } from './permissions'

const area = (key: string) => AREAS.find(a => a.key === key)!

describe('permissions', () => {
  it('writing includes reading; areas all members see are at least read', () => {
    expect(levelOf(area('health'), ['health.write'])).toBe('write')
    expect(levelOf(area('health'), ['health.read'])).toBe('read')
    expect(levelOf(area('health'), [])).toBe('none')
    expect(levelOf(area('events'), [])).toBe('read')
    expect(levelOf(area('bank'), ['all'])).toBe('write')
  })

  it('stores only what is needed', () => {
    expect(withLevel(area('mails'), ['mails.read', 'mails.approve'], 'write')).toEqual(['mails.approve', 'mails.write'])
    expect(withLevel(area('mails'), ['mails.write'], 'read')).toEqual(['mails.read'])
    expect(withLevel(area('events'), ['events.write'], 'read')).toEqual([])
  })

  it('summarizes a role', () => {
    expect(describePermissions(['org.admin', 'persons.write', 'mails.read', 'mails.approve']))
      .toBe('Organisation einrichten · Mitglieder: bearbeiten · Mails: lesen, freigeben')
    expect(describePermissions([])).toBe('keine Rechte')
    expect(describePermissions(['all'])).toBe('Alle Rechte')
  })
})
