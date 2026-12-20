import { describe, expect, it } from 'vitest'
import { isTyping, nextKey, shortcutFor } from './shortcuts'

describe('shortcuts', () => {
  it('completes a sequence', () => {
    const first = nextKey('', 'g')
    expect(first).toEqual({ typed: 'g' })
    expect(nextKey(first.typed, 'm').match?.route).toBe('members')
  })

  it('forgets a wrong second key and ignores keys that start nothing', () => {
    expect(nextKey('g', 'x')).toEqual({ typed: '' })
    expect(nextKey('', 'x')).toEqual({ typed: '' })
  })

  it('finds the shortcut of a route', () => {
    expect(shortcutFor('calendar')).toBe('g k')
    expect(shortcutFor('nope')).toBeUndefined()
  })

  it('leaves fields alone', () => {
    expect(isTyping({ tagName: 'INPUT' } as unknown as EventTarget)).toBe(true)
    expect(isTyping({ tagName: 'DIV', isContentEditable: false } as unknown as EventTarget)).toBe(false)
    expect(isTyping(null)).toBe(false)
  })
})
