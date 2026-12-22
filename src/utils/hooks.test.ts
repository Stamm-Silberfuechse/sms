import { describe, expect, it } from 'vitest'
import { areaLabel, eventLabel, hasRecipient, recipientLabels } from './hooks'

describe('hooks catalog', () => {
  it('has German labels for areas and events', () => {
    expect(areaLabel('fundsachen')).toBe('Fundsachen')
    expect(eventLabel('fundsachen', 'claimed')).toBe('als abgeholt markiert')
    expect(eventLabel('fundsachen', 'unknown')).toBe('unknown')
  })

  it('lists the recipients', () => {
    expect(recipientLabels({ to_creator: true, to_actor: false, to_roles: ['fr', 'x'] }, { fr: 'Führungsrunde' }))
      .toEqual(['Ersteller*in', 'Führungsrunde', 'x'])
  })

  it('needs a recipient', () => {
    expect(hasRecipient({ to_creator: false, to_actor: false, to_roles: [] })).toBe(false)
    expect(hasRecipient({ to_creator: false, to_actor: true, to_roles: [] })).toBe(true)
    expect(hasRecipient({ to_creator: false, to_actor: false, to_roles: ['fr'] })).toBe(true)
  })
})
