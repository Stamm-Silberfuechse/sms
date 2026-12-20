import { describe, expect, it } from 'vitest'
import { toKey } from './keys'

describe('toKey', () => {
  it('makes database keys from labels', () => {
    expect(toKey('Fahrten & Lager')).toBe('fahrten_lager')
    expect(toKey('Größe (T-Shirt)')).toBe('groesse_t_shirt')
    expect(toKey('  ')).toBe('eintrag')
  })
  it('stays unique', () => {
    expect(toKey('Meute', new Set(['meute', 'meute_2']))).toBe('meute_3')
  })
})
