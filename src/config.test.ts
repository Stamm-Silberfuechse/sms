import { describe, expect, it } from 'vitest'
import { googleUrl } from './config'

describe('googleUrl (#42)', () => {
  const oidc = { issuer: 'https://auth.example.org/application/o/sms-beta/', clientId: 'sms-beta' }

  it('is null without a Google source', () => {
    expect(googleUrl({ oidc })).toBeNull()
  })

  it('starts the source at Authentik and returns through the application\'s launch page (a relative next)', () => {
    const url = new URL(googleUrl({ oidc, google: { source: 'google', application: 'sms-beta' } })!)
    expect(url.origin).toBe('https://auth.example.org')
    expect(url.pathname).toBe('/source/oauth/login/google/')
    expect(url.searchParams.get('next')).toBe('/application/launch/sms-beta/')
  })
})
