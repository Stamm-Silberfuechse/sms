// Offline helpers (#283) that need no browser APIs, so they can be tested.

export const OFFLINE_MESSAGE = 'Keine Verbindung zum Server. Bitte versuch es noch einmal, sobald du wieder online bist.'

/** a request that never reached the server (no network, DNS, connection refused), as browsers and supabase-js report it */
export function isNetworkError (error: unknown): boolean {
  if (!error) {
    return false
  }
  const message = typeof error === 'string'
    ? error
    : String((error as { message?: unknown }).message ?? '')
  if (error instanceof TypeError && message === '') {
    return true
  }
  // Chrome "Failed to fetch", Firefox "NetworkError when attempting to fetch resource.", Safari "Load failed",
  // React Native style "Network request failed"; supabase-js prefixes them with "TypeError: "
  return /failed to fetch|networkerror|load failed|network request failed|network connection was lost/i.test(message)
}

/** where to go back to after the offline page: only paths inside the app, never the offline page itself */
export function returnPath (from: unknown): string {
  const path = typeof from === 'string' ? from : ''
  return path.startsWith('/') && !path.startsWith('//') && !path.startsWith('/offline') ? path : '/'
}
