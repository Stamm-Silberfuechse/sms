import type { HouseholdRow } from './households'
import { describe, expect, it } from 'vitest'
import { addressOf, matchesHousehold, membersOf } from './households'

const h: HouseholdRow = {
  id: '1', organization_id: 'o', name: 'Familie Müller', street: 'Hauptstr. 1', zip: '91054', city: 'Erlangen', phone: '', email: '',
  household_members: [
    { role: 'guardian', person: { id: 'a', first_name: 'Anna', last_name: 'Müller' } },
    { role: 'child', person: { id: 'b', first_name: 'Ben', last_name: 'Müller' } },
    { role: 'child', person: null },
  ],
  household_logins: [{ count: 0 }],
}

describe('households', () => {
  it('matches name, member names and city', () => {
    expect(matchesHousehold(h, 'muller')).toBe(true)
    expect(matchesHousehold(h, 'ben erlangen')).toBe(true)
    expect(matchesHousehold(h, 'nürnberg')).toBe(false)
  })

  it('splits members by role and skips hidden persons', () => {
    expect(membersOf(h, 'child').map(p => p.first_name)).toEqual(['Ben'])
    expect(membersOf(h, 'guardian')).toHaveLength(1)
  })

  it('builds the address', () => {
    expect(addressOf(h)).toBe('Hauptstr. 1, 91054 Erlangen')
    expect(addressOf({ street: '', zip: '', city: '' })).toBe('')
  })
})
