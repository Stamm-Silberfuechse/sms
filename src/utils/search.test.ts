import { describe, expect, it } from 'vitest'
import { fold, matchesQuery, matchScore } from './search'

const person = ['12', 'Marica', 'Beer', 'Eule', 'Meute, Sippe Füchse']

describe('matchesQuery', () => {
  it('finds by first name, last name and Fahrtenname', () => {
    expect(matchesQuery('marica', person)).toBe(true)
    expect(matchesQuery('beer', person)).toBe(true)
    expect(matchesQuery('Eule', person)).toBe(true)
  })

  it('needs every word, in any order, commas allowed', () => {
    expect(matchesQuery('Marica Beer', person)).toBe(true)
    expect(matchesQuery('Beer, Marica', person)).toBe(true)
    expect(matchesQuery('Marica Müller', person)).toBe(false)
  })

  it('ignores case and umlauts', () => {
    expect(matchesQuery('fuchse', person)).toBe(true)
    expect(matchesQuery('FÜCHSE', ['Fuchse'])).toBe(true)
    expect(fold('Straße')).toBe('strasse')
  })

  it('matches everything on an empty query and finds member numbers', () => {
    expect(matchesQuery('', person)).toBe(true)
    expect(matchesQuery(null, person)).toBe(true)
    expect(matchesQuery('12', person)).toBe(true)
  })
})

describe('matchScore', () => {
  it('is 0 when a word is missing and higher for better matches', () => {
    expect(matchScore('mitg', ['Mitglieder'])).toBeGreaterThan(matchScore('lied', ['Mitglieder']))
    expect(matchScore('lied', ['Mitglieder'])).toBeGreaterThan(0)
    expect(matchScore('xyz', ['Mitglieder'])).toBe(0)
  })

  it('lets later texts widen the search without ranking as the title', () => {
    expect(matchScore('eule', ['Marica Beer', 'Eule'])).toBeGreaterThan(0)
    expect(matchScore('marica', ['Marica Beer', 'Eule'])).toBeGreaterThan(matchScore('eule', ['Marica Beer', 'Eule']))
  })

  it('matches everything on an empty query', () => {
    expect(matchScore('', ['Irgendwas'])).toBe(1)
  })
})
