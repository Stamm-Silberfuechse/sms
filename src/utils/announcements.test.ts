import { describe, expect, it } from 'vitest'
import { phaseOf, prefillFromEvent, textToHtml, validLink, validUrl } from './announcements'

describe('links', () => {
  it('allows http(s) and internal paths only', () => {
    expect(validUrl('https://example.org/a?b=1')).toBe(true)
    expect(validUrl('https://example.org')).toBe(true)
    expect(validUrl('/anmeldung/abc')).toBe(true)
    expect(validUrl('/')).toBe(true)
    expect(validUrl('javascript:alert(1)')).toBe(false)
    expect(validUrl('//evil.example')).toBe(false)
    expect(validUrl('mailto:a@b.de')).toBe(false)
    expect(validUrl('example.org')).toBe(false)
  })

  it('needs a label of 1 to 60 characters', () => {
    expect(validLink({ label: 'Zur Anmeldung', url: '/x' })).toBe(true)
    expect(validLink({ label: '  ', url: '/x' })).toBe(false)
    expect(validLink({ label: 'x'.repeat(61), url: '/x' })).toBe(false)
  })
})

describe('textToHtml', () => {
  it('makes paragraphs and escapes', () => {
    expect(textToHtml('Eins <b>\nzwei\n\nDrei')).toBe('<p>Eins &lt;b&gt;<br>zwei</p><p>Drei</p>')
    expect(textToHtml('  ')).toBe('')
  })
})

describe('prefillFromEvent', () => {
  const event = {
    id: 'e1', title: 'Fahrt', description: 'Wir fahren.', starts_at: '2026-11-20T16:00:00Z',
    registration: true, registration_slug: 'fahrt-x', registration_deadline: '2026-11-10T22:00:00Z',
  }

  it('links to the registration until its deadline', () => {
    const p = prefillFromEvent(event, ['g1'])
    expect(p.links).toEqual([{ label: 'Zur Anmeldung', url: '/anmeldung/fahrt-x' }])
    expect(p.until.toISOString()).toBe('2026-11-10T22:00:00.000Z')
    expect(p.groups).toEqual(['g1'])
    expect(p.event_id).toBe('e1')
    expect(p.body_html).toBe('<p>Wir fahren.</p>')
  })

  it('links to the event until it starts when there is no registration', () => {
    const p = prefillFromEvent({ ...event, registration: false }, [])
    expect(p.links).toEqual([{ label: 'Zum Termin', url: '/termine/e1' }])
    expect(p.until.toISOString()).toBe('2026-11-20T16:00:00.000Z')
  })
})

describe('phaseOf', () => {
  const now = new Date('2026-10-24T12:00:00Z')
  it('tells planned, current and expired apart', () => {
    expect(phaseOf({ visible_from: '2026-10-25T00:00:00Z', visible_until: null }, now)).toBe('planned')
    expect(phaseOf({ visible_from: '2026-10-01T00:00:00Z', visible_until: null }, now)).toBe('current')
    expect(phaseOf({ visible_from: '2026-10-01T00:00:00Z', visible_until: '2026-10-20T00:00:00Z' }, now)).toBe('expired')
  })
})
