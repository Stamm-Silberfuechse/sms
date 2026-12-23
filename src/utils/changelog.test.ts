import { describe, expect, it } from 'vitest'
import changelog from '../../CHANGELOG.md?raw'
import { currentSection, issueUrl, itemParts, parseChangelog } from './changelog'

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

  it('reads optional titles and period headings without a version', () => {
    const [titled, plain, period, range] = parseChangelog(`## 2026.12.23+7 – 23.12.2026 · Google Kalender · Teil 1
- a
## 2026.12.23+8 – 23.12.2026
- b
## 19.10.2026 · Das neue SMS
- c
## Dezember 2025 bis Juli 2026 · Die erste Fassung
- d
`)
    expect(titled).toMatchObject({ version: '2026.12.23+7', date: '23.12.2026', title: 'Google Kalender · Teil 1', unreleased: false })
    expect(plain).toMatchObject({ version: '2026.12.23+8', date: '23.12.2026', title: '' })
    expect(period).toMatchObject({ version: '', date: '19.10.2026', title: 'Das neue SMS', unreleased: false })
    expect(range).toMatchObject({ version: '', date: 'Dezember 2025 bis Juli 2026', title: 'Die erste Fassung' })
    expect(parseChangelog('## Unveröffentlicht · Bald\n- e')[0]).toMatchObject({ unreleased: true, version: 'Unveröffentlicht', title: 'Bald' })
    expect(currentSection([period!], '')).toBeUndefined()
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

  it('links issues of this repository and of the archive', () => {
    expect(itemParts('Neu (#12, sms-archiv#234) und Stamm-Silberfuechse/sms-archiv#5.')).toEqual([
      { text: 'Neu (' },
      { text: '#12', href: 'https://github.com/Stamm-Silberfuechse/sms/issues/12' },
      { text: ', ' },
      { text: 'Archiv #234', href: 'https://github.com/Stamm-Silberfuechse/sms-archiv/issues/234' },
      { text: ') und ' },
      { text: 'Archiv #5', href: issueUrl(5, true) },
      { text: '.' },
    ])
    expect(itemParts('(Teil von sms-archiv#236)').map(p => p.href)).toEqual([undefined, issueUrl(236, true), undefined])
  })

  it('leaves look-alikes and markdown links alone', () => {
    expect(itemParts('C#1, a/#2, ##3, x#4')).toEqual([{ text: 'C#1, a/#2, ##3, x#4' }])
    expect(itemParts('[#7](https://example.org/7) #8')).toEqual([
      { text: '#7', href: 'https://example.org/7' },
      { text: ' ' },
      { text: '#8', href: issueUrl(8) },
    ])
  })

  it('never makes a link of a script URL', () => {
    expect(itemParts('[x](javascript:alert(1))')).toEqual([{ text: '[x](javascript:alert(1))' }])
  })
})

describe('CHANGELOG.md', () => {
  const sections = parseChangelog(changelog)

  it('has a title on every released section and only versions or periods as headings', () => {
    for (const s of sections.filter(s => !s.unreleased)) {
      expect(s.title, s.heading).not.toBe('')
      expect(s.version !== '' || s.date !== '', s.heading).toBe(true)
    }
  })

  it('writes references from before the move (2026-12-20) as archive references', () => {
    // the day of a version as a number (2026.12.9+3 -> 20261209); period headings are all from before the move
    const day = (version: string) => {
      const [y = 0, m = 0, d = 0] = version.split(/[.+]/).map(Number)
      return y * 10_000 + m * 100 + d
    }
    const before = sections.filter(s => !s.unreleased && (s.version === '' || day(s.version) < 20_261_220))
    expect(before.length).toBeGreaterThan(25)
    for (const item of before.flatMap(s => s.groups.flatMap(g => g.items))) {
      for (const part of itemParts(item).filter(p => p.href)) {
        expect(part.href, item).toMatch(/^https:\/\/github\.com\/Stamm-Silberfuechse\/sms-archiv\/issues\/\d+$/)
      }
    }
  })
})
