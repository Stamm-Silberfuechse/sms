import { describe, expect, it } from 'vitest'
import { type ChronikEntry, filterEntries, groupByMonth, neighbourYears } from './chronik'

function entry (title: string, starts_at: string, extra: Partial<ChronikEntry> = {}): ChronikEntry {
  return {
    event_id: title, title, starts_at, ends_at: null, all_day: false, location: '', groups: [], calendar_id: null,
    gallery_id: null, photo_count: 0, cover_path: null, has_report: false, published: false, ...extra,
  }
}
const all = { search: '', groups: [], onlyPhotos: false, onlyReports: false, newestFirst: false }
const entries = [
  entry('Sommerlager', '2022-07-20T10:00:00Z', { photo_count: 5, groups: ['a'], location: 'Flöha' }),
  entry('Altpapier', '2022-03-05T10:00:00Z', { groups: ['b'], has_report: true }),
  entry('Singen', '2022-07-02T10:00:00Z'),
]

describe('filterEntries', () => {
  it('sorts oldest first by default and newest first on request', () => {
    expect(filterEntries(entries, all).map(e => e.title)).toEqual(['Altpapier', 'Singen', 'Sommerlager'])
    expect(filterEntries(entries, { ...all, newestFirst: true }).map(e => e.title)).toEqual(['Sommerlager', 'Singen', 'Altpapier'])
  })
  it('searches title and location', () => {
    expect(filterEntries(entries, { ...all, search: 'flöha' }).map(e => e.title)).toEqual(['Sommerlager'])
    expect(filterEntries(entries, { ...all, search: 'alt' }).map(e => e.title)).toEqual(['Altpapier'])
  })
  it('narrows by group, photos and report', () => {
    expect(filterEntries(entries, { ...all, groups: ['b'] }).map(e => e.title)).toEqual(['Altpapier'])
    expect(filterEntries(entries, { ...all, onlyPhotos: true }).map(e => e.title)).toEqual(['Sommerlager'])
    expect(filterEntries(entries, { ...all, onlyReports: true }).map(e => e.title)).toEqual(['Altpapier'])
  })
})

describe('groupByMonth', () => {
  it('names a month once', () => {
    const groups = groupByMonth(filterEntries(entries, all))
    expect(groups.map(g => [g.month, g.entries.length])).toEqual([['März', 1], ['Juli', 2]])
  })
})

describe('neighbourYears', () => {
  it('finds the years around, skipping gaps', () => {
    expect(neighbourYears([2020, 2022, 2025], 2022)).toEqual([2020, 2025])
    expect(neighbourYears([2020, 2022], 2020)).toEqual([null, 2022])
    expect(neighbourYears([2020, 2022], 2022)).toEqual([2020, null])
  })
})
