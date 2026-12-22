import { describe, expect, it, vi } from 'vitest'

vi.mock('./auth', () => ({ accessToken: vi.fn(async () => 'user-token') }))

describe('Realtime connects with the login, not the public key (#16)', () => {
  it('sends the public key only until the first access token is known', async () => {
    const { initSupabase, realtimeParams, supabase } = await import('./supabase')
    const params = realtimeParams('anon')
    expect(params()).toEqual({ apikey: 'anon' })
    initSupabase({ supabase: { url: 'https://sms.example.org', anonKey: 'anon' } } as never)
    await vi.waitFor(() => expect(params()).toEqual({ apikey: 'user-token' }))
    const socket = (supabase.realtime as unknown as { socketAdapter: { socket: { params: () => Record<string, string> } } }).socketAdapter.socket
    expect(socket.params()).toEqual({ apikey: 'user-token' })
  })
})
