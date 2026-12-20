import { describe, expect, it } from 'vitest'
import { currentSection, itemParts, parseChangelog } from './changelog'

const TEXT = `# Änderungen

## Unveröffentlicht

### Neu
- Eins.

## 2026.10.23+4 – 23.10.2026

### Neu
- Zwei (#1).
- Drei mit [Link](https://example.org/x).
### Behoben
- Vier.
`

describe('parseChangelog', () => {
  const sections = parseChangelog(TEXT)

  it('reads sections, groups and items', () => {
    expect(sections.map(s => s.heading)).toEqual(['Unveröffentlicht', '2026.10.23+4 – 23.10.2026'])
    expect(sections[0]).toMatchObject({ unreleased: true, version: 'Unveröffentlicht', date: '' })
    expect(sections[1]).toMatchObject({ unreleased: false, version: '2026.10.23+4', date: '23.10.2026' })
    expect(sections[1]!.groups.map(g => [g.title, g.items.length])).toEqual([['Neu', 2], ['Behoben', 1]])
  })

  it('finds the section of the running version', () => {
    expect(currentSection(sections, '2026.10.23+4')?.date).toBe('23.10.2026')
    expect(currentSection(sections, '2026.10.99+1')).toBeUndefined()
  })
})

describe('itemParts', () => {
  it('turns links into parts and drops images', () => {
    expect(itemParts('Siehe [hier](https://example.org/a) und ![x](https://e.org/i.png)mehr')).toEqual([
      { text: 'Siehe ' },
      { text: 'hier', href: 'https://example.org/a' },
      { text: ' und mehr' },
    ])
  })

  it('never makes a link of a script URL', () => {
    expect(itemParts('[x](javascript:alert(1))')).toEqual([{ text: '[x](javascript:alert(1))' }])
  })
})
