import type { HookEvent } from '@/types/db'
import { describe, expect, it } from 'vitest'
import { areaLabel, eventLabel, grants, groupCatalog, hasRecipient, recipientLabels, roleSeesAll, testSummary } from './hooks'
import { CHANNEL_DEFAULTS, channelOn, NOTIFICATION_KINDS, preferenceKey } from './notificationKinds'

function row (area: string, event: string, sort: number, extra: Partial<HookEvent> = {}): HookEvent {
  return {
    area, event, area_label: area === 'fundsachen' ? 'Fundsachen' : 'Termine', label: event, title: event, gate: null,
    check_table: area, path: '', batch: false, sort, ...extra,
  }
}
const catalog = [row('termine', 'created', 200, { gate: 'events.write' }), row('fundsachen', 'claimed', 102, { label: 'als abgeholt markiert' }), row('fundsachen', 'created', 100)]

describe('hooks catalog', () => {
  it('groups the catalog by area in its order', () => {
    const areas = groupCatalog(catalog)
    expect(areas.map(a => a.key)).toEqual(['fundsachen', 'termine'])
    expect(areas[0]!.events.map(e => e.event)).toEqual(['created', 'claimed'])
    expect(areas[0]!.label).toBe('Fundsachen')
  })

  it('has German labels for areas and events', () => {
    expect(areaLabel(catalog, 'fundsachen')).toBe('Fundsachen')
    expect(eventLabel(catalog, 'fundsachen', 'claimed')).toBe('als abgeholt markiert')
    expect(eventLabel(catalog, 'fundsachen', 'unknown')).toBe('unknown')
  })

  it('knows which roles see everything of an event', () => {
    expect(grants(['persons.write'], 'persons.read')).toBe(true)
    expect(grants(['all'], 'ledger.read')).toBe(true)
    expect(grants(['mails.approve'], 'mails.read')).toBe(true)
    expect(grants(['persons.read'], 'persons.write')).toBe(false)
    expect(roleSeesAll(catalog[0], ['events.write'])).toBe(true)
    expect(roleSeesAll(catalog[0], ['persons.read'])).toBe(false)
    expect(roleSeesAll(catalog[1], []), 'no gate: every member').toBe(true)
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

  it('sums up a test', () => {
    expect(testSummary({ recipients: 0, pushed: 0, mailed: 0 })).toMatch(/niemand/)
    expect(testSummary({ recipients: 1, pushed: 2, mailed: 1 })).toBe('Test: 1 Person hat eine Benachrichtigung bekommen (2 Push, 1 E-Mail).')
    expect(testSummary({ recipients: 3, pushed: 0, mailed: 3 })).toContain('3 Personen haben')
  })
})

describe('notification choices', () => {
  it('has a push and a mail default for every kind', () => {
    for (const k of NOTIFICATION_KINDS) {
      expect(typeof CHANNEL_DEFAULTS.push[k.key]).toBe('boolean')
      expect(typeof CHANNEL_DEFAULTS.mail[k.key]).toBe('boolean')
    }
  })

  it('reads the stored choice or the default', () => {
    expect(preferenceKey('mail', 'feed')).toBe('mail:feed')
    expect(channelOn({}, 'mail', 'feed')).toBe(false)
    expect(channelOn({}, 'mail', 'tasks')).toBe(false)
    expect(channelOn({ 'mail:feed': true }, 'mail', 'feed')).toBe(true)
    expect(channelOn({ 'push:hooks': false }, 'push', 'hooks')).toBe(false)
  })
})
