import type { FieldDefinition } from '@/types/db'
import { describe, expect, it } from 'vitest'
import { type AuditEntry, categoryOf, fieldLabel, formatValue, groupByDay, isLongText, type LabelContext, visibleChanges } from './audit'

function def (section: FieldDefinition['section'], key: string, label: string, type: FieldDefinition['type'] = 'text'): FieldDefinition {
  return { organization_id: 'o', section, key, label, type, options: [], required: false, active: true, sort: 0 }
}

const ctx: LabelContext = {
  fields: [def('general', 'schuhgroesse', 'Schuhgröße'), def('health', 'allergien', 'Allergien'), def('general', 'schwimmer', 'Schwimmer', 'boolean')],
  groups: new Map([['g1', { name: 'Wölflinge' }]]),
  calendars: new Map([['c1', { name: 'Lager' }]]),
  names: new Map([['h1', 'Familie Meier']]),
}

describe('fieldLabel', () => {
  it('knows the base fields', () => {
    expect(fieldLabel('persons', 'mobile', ctx)).toBe('Mobil')
    expect(fieldLabel('events', 'starts_at', ctx)).toBe('Beginn')
  })
  it('uses the field definition for custom and detail fields', () => {
    expect(fieldLabel('persons', 'custom.schuhgroesse', ctx)).toBe('Schuhgröße')
    expect(fieldLabel('person_details', 'data.allergien', ctx)).toBe('Allergien')
  })
  it('falls back to the raw key', () => {
    expect(fieldLabel('persons', 'custom.unbekannt', ctx)).toBe('unbekannt')
    expect(fieldLabel('persons', 'zukunft', ctx)).toBe('zukunft')
    expect(fieldLabel('nirgends', 'x', ctx)).toBe('x')
  })
})

describe('formatValue', () => {
  it('formats booleans, dates and empties', () => {
    expect(formatValue('events', 'all_day', true, ctx)).toBe('ja')
    expect(formatValue('events', 'all_day', false, ctx)).toBe('nein')
    expect(formatValue('persons', 'birthday', '2014-03-01', ctx)).toBe('01.03.2014')
    expect(formatValue('events', 'starts_at', '2026-10-20T18:30:00+00:00', ctx)).toMatch(/^20\.10\.2026 \d{2}:30$/)
    expect(formatValue('persons', 'email', null, ctx)).toBe('–')
    expect(formatValue('persons', 'email', '', ctx)).toBe('–')
  })
  it('translates enums and ids', () => {
    expect(formatValue('persons', 'status', 'active', ctx)).toBe('Aktiv')
    expect(formatValue('household_members', 'role', 'guardian', ctx)).toBe('Erziehungsberechtigt')
    expect(formatValue('group_memberships', 'group_id', 'g1', ctx)).toBe('Wölflinge')
    expect(formatValue('events', 'calendar_id', 'c1', ctx)).toBe('Lager')
    expect(formatValue('household_members', 'household_id', 'h1', ctx)).toBe('Familie Meier')
    expect(formatValue('household_members', 'household_id', 'gone', ctx)).toBe('ein Haushalt')
    expect(formatValue('photo_faces', 'person_id', 'gone', ctx)).toBe('–')
  })
  it('handles objects, custom booleans and unknown keys', () => {
    expect(formatValue('events', 'attachments', [{ path: 'a' }], ctx)).toBe('geändert')
    expect(formatValue('photo_faces', 'box', { x: 1 }, ctx)).toBe('geändert')
    expect(formatValue('persons', 'custom.schwimmer', 'true', ctx)).toBe('ja')
    expect(formatValue('persons', 'mystery', 42, ctx)).toBe('42')
  })
})

describe('entries', () => {
  const entry = (source: string, section = 'general', at = '2026-10-20T10:00:00Z'): AuditEntry =>
    ({ id: 1, at, by: null, by_name: 'System', source, section, action: 'update', changes: {} })

  it('sorts entries into filter chips', () => {
    expect(categoryOf(entry('persons'))).toBe('general')
    expect(categoryOf(entry('person_details', 'health'))).toBe('health')
    expect(categoryOf(entry('person_details', 'bank'))).toBe('bank')
    expect(categoryOf(entry('household_members'))).toBe('household')
    expect(categoryOf(entry('households'))).toBe('household')
    expect(categoryOf(entry('group_memberships'))).toBe('groups')
    expect(categoryOf(entry('photo_faces'))).toBe('photos')
  })
  it('hides derived fields', () => {
    expect(visibleChanges({ city: { old: 'a', new: 'b' }, lat: { old: 1, new: 2 } }).map(([k]) => k)).toEqual(['city'])
  })
  it('groups by day and keeps the order', () => {
    const days = groupByDay([entry('persons', 'general', '2026-10-20T12:00:00'), entry('persons', 'general', '2026-10-20T08:00:00'), entry('persons', 'general', '2026-10-19T08:00:00')])
    expect(days.map(d => d.entries.length)).toEqual([2, 1])
    expect(days[0].day).toBe('Dienstag, 20. Oktober 2026')
  })
  it('folds long or formatted text', () => {
    expect(isLongText('kurz')).toBe(false)
    expect(isLongText('x'.repeat(81))).toBe(true)
    expect(isLongText('<p>Hallo</p>')).toBe(true)
  })
})
