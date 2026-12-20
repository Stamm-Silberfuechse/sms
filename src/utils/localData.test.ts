import { describe, expect, it } from 'vitest'
import { clearPersonalLocalData } from './localData'

/** like localStorage: the entries are the object's own keys */
function fakeStorage (entries: Record<string, string>): Storage {
  const store = { ...entries }
  Object.defineProperty(store, 'removeItem', { value: (key: string) => delete store[key] })
  return store as unknown as Storage
}

describe('clearPersonalLocalData', () => {
  it('removes searches and drafts, keeps view settings', () => {
    const storage = fakeStorage({
      'sms.recentSearch': '[{"title":"Max Muster"}]',
      'sms-report-draft-1': '{"text":"Bericht"}',
      'sms-feed-draft-2': 'Wir sind da',
      'sms-theme': 'dark',
      'sms-calendar-view': 'week',
    })
    clearPersonalLocalData(storage)
    expect(Object.keys(storage).toSorted()).toEqual(['sms-calendar-view', 'sms-theme'])
  })

  it('does not fail without storage', () => {
    expect(() => clearPersonalLocalData({ get length (): number {
      throw new Error('blocked')
    } } as unknown as Storage)).not.toThrow()
    expect(() => clearPersonalLocalData()).not.toThrow()
  })
})
