import type { RuntimeConfig } from '@/config'
// Supabase without Supabase Auth: every request carries the Authentik access token, which
// PostgREST, Realtime and Storage verify themselves. Row-level security does the rest.
import type { SupabaseClient } from '@supabase/supabase-js'
import { createClient } from '@supabase/supabase-js'
import { trackedFetch } from '@/composables/connection'
import { isNetworkError, OFFLINE_MESSAGE } from '@/utils/offline'
import { viewAs } from '@/utils/viewAs'
import { accessToken } from './auth'

let client: SupabaseClient | null = null

/** the client, usable once initSupabase() ran at startup (main.ts, before anything else) */
export const supabase = new Proxy({} as SupabaseClient, {
  get (_, key) {
    if (!client) {
      throw new Error('initSupabase() has not run yet')
    }
    const value = Reflect.get(client, key)
    return typeof value === 'function' ? value.bind(client) : value
  },
})

export function initSupabase (config: RuntimeConfig) {
  client = createClient(config.supabase.url, config.supabase.anonKey, {
    accessToken,
    // while an administrator looks at the app as another role, every request says so (the database checks it);
    // every request tells the connection state whether the server answered (#283)
    global: {
      fetch: (input, init) => {
        const key = viewAs()
        if (!key) {
          return trackedFetch(input, init)
        }
        const headers = new Headers(init?.headers)
        headers.set('x-sms-view-as', key)
        return trackedFetch(input, { ...init, headers })
      },
    },
  })
}

/** German message for a failed request, for notifications; details go to the console. */
export function describeError (error: { code?: string, message?: string } | null | undefined): string {
  if (!error) {
    return ''
  }
  console.error(error)
  if (isNetworkError(error)) {
    return OFFLINE_MESSAGE
  }
  if (error.code === '42501') {
    // the database's own German messages (e.g. "Nur die Mitgliederverwaltung darf ...") explain more
    const generic = !error.message || /permission denied|row-level security/i.test(error.message)
    return generic ? 'Dafür fehlt dir die Berechtigung.' : error.message!
  }
  if (error.code === '23505') {
    return 'Das gibt es schon.'
  }
  if (error.code === '23503') {
    return 'Das wird noch verwendet.'
  }
  return 'Das hat nicht geklappt. Bitte versuch es noch einmal.'
}
