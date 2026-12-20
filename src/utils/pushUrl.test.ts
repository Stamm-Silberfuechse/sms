import { describe, expect, it } from 'vitest'
import { pushTarget } from './pushUrl'

const ORIGIN = 'https://sms.example.org'

describe('pushTarget', () => {
  it('keeps paths and addresses of the app', () => {
    expect(pushTarget('/kalender/42?tab=feed', ORIGIN)).toBe(`${ORIGIN}/kalender/42?tab=feed`)
    expect(pushTarget(`${ORIGIN}/mails/7`, ORIGIN)).toBe(`${ORIGIN}/mails/7`)
  })

  it('sends missing or empty values to the start page', () => {
    expect(pushTarget(undefined, ORIGIN)).toBe(`${ORIGIN}/`)
    expect(pushTarget('', ORIGIN)).toBe(`${ORIGIN}/`)
    expect(pushTarget(42, ORIGIN)).toBe(`${ORIGIN}/`)
  })

  it('does not follow other sites, also when they look like paths', () => {
    expect(pushTarget('https://evil.example/login', ORIGIN)).toBe(`${ORIGIN}/`)
    expect(pushTarget('//evil.example/login', ORIGIN)).toBe(`${ORIGIN}/`)
    expect(pushTarget('https://sms.example.org.evil.example/', ORIGIN)).toBe(`${ORIGIN}/`)
    expect(pushTarget('javascript:alert(1)', ORIGIN)).toBe(`${ORIGIN}/`)
    expect(pushTarget('data:text/html,x', ORIGIN)).toBe(`${ORIGIN}/`)
  })

  it('carries the notification so the app can mark it as read', () => {
    const id = '0b5d6a1e-4c55-4f0b-9a35-1d2c3b4a5f60'
    expect(pushTarget('/konto', ORIGIN, id)).toBe(`${ORIGIN}/konto?n=${id}`)
    expect(pushTarget('/kalender?tab=feed', ORIGIN, id)).toBe(`${ORIGIN}/kalender?tab=feed&n=${id}`)
    expect(pushTarget('/konto', ORIGIN, 'x&y=1')).toBe(`${ORIGIN}/konto`)
    expect(pushTarget('https://evil.example/', ORIGIN, id)).toBe(`${ORIGIN}/`)
  })
})
