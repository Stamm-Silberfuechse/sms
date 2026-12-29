import type { RuntimeConfig } from '@/config'
// Sign-in with Authentik (OIDC authorization code + PKCE, public client). The access token is what
// Supabase verifies; refresh tokens keep the session alive without a redirect.
import type { User } from 'oidc-client-ts'
import { ErrorResponse, UserManager, WebStorageStateStore } from 'oidc-client-ts'
import { checkConnection } from '@/composables/connection'
import { clearPersonalLocalData } from '@/utils/localData'
import { deleteOfflineData } from '@/utils/offlineDb'

let manager: UserManager
let refreshing: Promise<User | null> | null = null

/** renew this many seconds before the access token expires */
const RENEW_BEFORE = 60
/** set before logging out, so the landing page shows "abgemeldet" instead of signing in again */
const LOGGED_OUT_KEY = 'sms-logged-out'

export function initAuth (config: RuntimeConfig) {
  manager = new UserManager({
    authority: config.oidc.issuer,
    client_id: config.oidc.clientId,
    redirect_uri: `${location.origin}/auth/callback`,
    post_logout_redirect_uri: `${location.origin}/`,
    scope: 'openid email profile offline_access supabase',
    userStore: new WebStorageStateStore({ store: localStorage }),
    // renewals go through accessToken() below, so parallel requests share one refresh
    automaticSilentRenew: false,
  })
}

export async function currentUser (): Promise<User | null> {
  const user = await manager.getUser()
  return user && !user.expired ? user : await refresh(user)
}

/** Fetches the profile anew (name, e-mail changed at Authentik), by renewing the tokens; keeps the old session when that fails. */
export async function renewProfile (): Promise<User | null> {
  const user = await manager.getUser()
  return user ? (await refresh(user)) ?? user : null
}

/** A valid access token, refreshed when it's about to expire; null when signed out. */
export async function accessToken (): Promise<string | null> {
  const user = await manager.getUser()
  if (!user) {
    return null
  }
  if ((user.expires_in ?? 0) > RENEW_BEFORE) {
    return user.access_token
  }
  return (await refresh(user))?.access_token ?? null
}

async function refresh (user: User | null): Promise<User | null> {
  if (!user?.refresh_token) {
    return null
  }
  refreshing ??= manager.signinSilent()
    .catch(async error => {
      console.warn('token refresh failed', error)
      // refresh token expired or revoked (e.g. logged out in Authentik, password changed): start over. Authentik's refusal
      // often comes without CORS headers, so the browser reports it as a failed fetch, like a missing network: only when the
      // own server is out of reach too, the device is offline and the session stays (#283; it renews once the server is
      // back, and the offline page knows whose Fahrtenmappen are on the device).
      if (error instanceof ErrorResponse || await checkConnection()) {
        await manager.removeUser()
      }
      return null
    })
    .finally(() => {
      refreshing = null
    })
  return refreshing
}

export async function login (returnTo = '/') {
  sessionStorage.removeItem(LOGGED_OUT_KEY)
  await manager.signinRedirect({ state: { returnTo } })
}

/** a new sign-in even with a running Authentik session (prompt=login), e.g. to add the second factor to the token (#117) */
export async function loginAgain (returnTo = '/') {
  sessionStorage.removeItem(LOGGED_OUT_KEY)
  await manager.signinRedirect({ state: { returnTo }, prompt: 'login' })
}

/** Completes the redirect from Authentik; returns where the user wanted to go. */
export async function completeLogin (): Promise<string> {
  const user = await manager.signinRedirectCallback()
  const returnTo = (user.state as { returnTo?: string } | undefined)?.returnTo
  return returnTo?.startsWith('/') ? returnTo : '/'
}

/** Ends the Authentik session too (provider invalidation flow), then returns to the app. */
export async function logout () {
  sessionStorage.setItem(LOGGED_OUT_KEY, '1')
  clearPersonalLocalData()
  // Fahrtenmappen and their passkey ids (#284): the next person on this device must not find them
  await deleteOfflineData()
  const user = await manager.getUser()
  // the refresh token (30 days) must not outlive the sign-out (#237); a failing revocation must not keep anybody signed in
  await Promise.race([
    manager.revokeTokens(['refresh_token', 'access_token']).catch(error => console.warn('token revocation failed', error)),
    new Promise(resolve => setTimeout(resolve, 3000)),
  ])
  await manager.removeUser()
  await manager.signoutRedirect({ id_token_hint: user?.id_token })
}

/** the login of the last session on this device, also when its tokens have run out (offline page, #283) */
export async function lastAccountId (): Promise<string | null> {
  return (await manager.getUser())?.profile.sub ?? null
}

export function justLoggedOut (): boolean {
  return sessionStorage.getItem(LOGGED_OUT_KEY) === '1'
}
