// Is the server reachable (#283)? The browser's navigator.onLine only knows whether there is a network at all; on a camp site
// with a phone that has a signal but no data, or a Wi-Fi without internet, it still says "online". So every request to the
// own server (Supabase, sms-api) reports here: a network failure marks the app offline, any answer marks it online again.
// While offline, a light check (/api/health) runs every 20 s and on the browser's "online" event.
import { ref } from 'vue'
import { isNetworkError } from '@/utils/offline'

/** the server answered the last request (or nothing failed yet) */
export const online = ref(typeof navigator === 'undefined' ? true : navigator.onLine)

const RETRY_MS = 20_000
let timer: ReturnType<typeof setTimeout> | null = null
let checking: Promise<boolean> | null = null

function markOnline () {
  online.value = true
  if (timer) {
    clearTimeout(timer)
    timer = null
  }
}

function markOffline () {
  online.value = false
  timer ??= setTimeout(() => {
    timer = null
    void checkConnection()
  }, RETRY_MS)
}

/** asks the server once whether it is there; updates `online` */
export function checkConnection (): Promise<boolean> {
  if (!navigator.onLine) {
    markOffline()
    return Promise.resolve(false)
  }
  checking ??= fetch('/api/health', { cache: 'no-store' })
    .then(res => res.ok, () => false)
    .then(ok => {
      if (ok) {
        markOnline()
      } else {
        markOffline()
      }
      return ok
    })
    .finally(() => {
      checking = null
    })
  return checking
}

/** fetch for the app's own server: notes whether the server answered */
export async function trackedFetch (input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  try {
    const res = await fetch(input, init)
    // an answer to a request sent before the network went away says nothing about now
    if (navigator.onLine) {
      markOnline()
    }
    return res
  } catch (error) {
    if (isNetworkError(error)) {
      markOffline()
    }
    throw error
  }
}

let watching = false
/** follows the browser's online/offline events (once, at start) */
export function watchConnection () {
  if (watching || typeof window === 'undefined') {
    return
  }
  watching = true
  window.addEventListener('offline', markOffline)
  window.addEventListener('online', () => void checkConnection())
}
