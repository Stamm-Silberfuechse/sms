import { describe, expect, it } from 'vitest'
import { nameFormats, websiteName } from './website'

const marc = { first_name: 'Marc', last_name: 'Muster', nickname: 'Balu' }
const bella = { first_name: 'Bella', last_name: 'Beispiel', nickname: '' }

describe('website names', () => {
  it('shows the chosen form, like the database does', () => {
    expect(websiteName(marc, 'first')).toBe('Marc')
    expect(websiteName(marc, 'full')).toBe('Marc Muster')
    expect(websiteName(marc, 'nickname')).toBe('Balu')
    expect(websiteName(marc, 'first_nickname')).toBe('Marc (Balu)')
    expect(websiteName(bella, 'nickname')).toBe('Bella')
  })

  it('offers the Fahrtenname only to those who have one', () => {
    expect(nameFormats(marc).map(f => f.title)).toEqual(['Marc', 'Marc Muster', 'Balu', 'Marc (Balu)'])
    expect(nameFormats(bella).map(f => f.value)).toEqual(['first', 'full'])
  })
})
