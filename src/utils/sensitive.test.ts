import { describe, expect, it } from 'vitest'
import { changeRows } from './activity'
import { isSealedChange, sealedText } from './audit'
import { needsOf } from './listData'
import { sectionsOf } from './sensitive'

describe('encrypted data', () => {
  it('logs show that something changed, not the value', () => {
    const change = { sealed: true, action: 'removed' as const }
    expect(isSealedChange(change)).toBe(true)
    expect(isSealedChange({ old: 'a', new: 'b' })).toBe(false)
    expect(sealedText(change)).toBe('entfernt')
    expect(sealedText({ sealed: true, action: 'set' })).toBe('eingetragen')
  })

  it('the activity log lists each changed health field', () => {
    const rows = changeRows({ data: { sealed: true, action: 'changed', fields: ['allergies', 'diet'] }, section: { new: 'health' } })
    expect(rows.map(r => r[0])).toEqual(['data.allergies', 'data.diet', 'section'])
    expect(isSealedChange(rows[0]![2])).toBe(true)
  })

  it('lists fetch encrypted data only for columns and filters that need it', () => {
    expect(needsOf(['first_name', 'birthday'], 'x')).toEqual({ sections: [], purpose: 'x' })
    expect(needsOf(['first_name', 'bank.iban'], 'x').sections).toEqual(['bank'])
    expect(needsOf(['health.allergies', 'bank.iban'], 'x').sections).toEqual(['health', 'bank'])
    expect(sectionsOf(['health.diet', 'bank.iban', 'name'])).toEqual(['health', 'bank'])
  })
})
