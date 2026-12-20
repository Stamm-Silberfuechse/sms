import { describe, expect, it } from 'vitest'
import { badgeText, topicIcon } from './notifications'

describe('notifications', () => {
  it('has an icon for every topic sms-api sends, and a bell for the rest', () => {
    for (const topic of ['announcement', 'feed', 'hook', 'mail', 'registration', 'test', 'ticket']) {
      expect(topicIcon(topic)).not.toBe('mdi-bell-outline')
    }
    expect(topicIcon('')).toBe('mdi-bell-outline')
  })

  it('caps the count on the bell', () => {
    expect(badgeText(3)).toBe('3')
    expect(badgeText(120)).toBe('99+')
  })
})
