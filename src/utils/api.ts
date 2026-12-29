// Calls to sms-api (/api on the app's own origin), with the user's Authentik token.
import { trackedFetch } from '@/composables/connection'
import { askForMfa } from '@/composables/mfa'
import { accessToken } from '@/plugins/auth'
import { isNetworkError, OFFLINE_MESSAGE } from '@/utils/offline'
import { authHeaders } from '@/utils/viewAs'

export class ApiError extends Error {
  /** code: a machine-readable reason from sms-api, e.g. mfa_required (#117) */
  constructor (public status: number, message: string, public code?: string) {
    super(message)
  }
}

/** the error of a failed answer; a missing second factor also opens MfaDialog */
function failure (status: number, body: { error?: string, code?: string }, fallback: string): ApiError {
  if (body.code === 'mfa_required') {
    askForMfa()
  }
  return new ApiError(status, body.error ?? fallback, body.code)
}

export async function api<T> (path: string, init: RequestInit = {}): Promise<T> {
  const token = await accessToken()
  const res = await trackedFetch(`/api${path}`, {
    ...init,
    headers: {
      ...(init.body ? { 'content-type': 'application/json' } : {}),
      ...init.headers,
      ...authHeaders(token),
    },
  }).catch((error: unknown) => {
    throw isNetworkError(error) ? new ApiError(0, OFFLINE_MESSAGE) : error
  })
  const body = await res.json().catch(() => ({}))
  if (!res.ok) {
    throw failure(res.status, body, 'Das hat nicht geklappt. Bitte versuch es noch einmal.')
  }
  return body as T
}

/** a file from sms-api (e.g. a SEPA XML), saved by the browser under the name the server gives */
export async function apiDownload (path: string, fallbackName: string): Promise<void> {
  const token = await accessToken()
  const res = await trackedFetch(`/api${path}`, { headers: authHeaders(token) })
  if (!res.ok) {
    const body = await res.json().catch(() => ({}))
    throw failure(res.status, body, 'Herunterladen fehlgeschlagen.')
  }
  const name = fileNameOf(res.headers.get('content-disposition')) ?? fallbackName
  const url = URL.createObjectURL(await res.blob())
  const a = Object.assign(document.createElement('a'), { href: url, download: name })
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

/** the file name of a Content-Disposition header (plain or RFC 5987) */
export function fileNameOf (header: string | null): string | undefined {
  const encoded = /filename\*=UTF-8''([^;]+)/i.exec(header ?? '')?.[1]
  if (encoded) {
    try {
      return decodeURIComponent(encoded)
    } catch {
      return undefined
    }
  }
  return /filename="([^"]+)"/.exec(header ?? '')?.[1]
}

/** sends a file as the raw request body (sms-api checks what it really is) and returns the JSON answer */
export async function apiUpload<T> (path: string, file: Blob): Promise<T> {
  const token = await accessToken()
  const res = await trackedFetch(`/api${path}`, {
    method: 'POST',
    headers: { 'content-type': file.type || 'application/octet-stream', ...authHeaders(token) },
    body: file,
  })
  const body = await res.json().catch(() => ({}))
  if (!res.ok) {
    throw failure(res.status, body, 'Hochladen fehlgeschlagen.')
  }
  return body as T
}

/** a file from sms-api shown in a new tab (PDF and images), without ever putting the token into an address */
export async function apiView (path: string): Promise<void> {
  // the tab opens right away (a popup blocker only allows that inside the click), the file follows
  const tab = window.open('', '_blank')
  try {
    const token = await accessToken()
    const res = await trackedFetch(`/api${path}`, { headers: authHeaders(token) })
    if (!res.ok) {
      const body = await res.json().catch(() => ({}))
      throw failure(res.status, body, 'Öffnen fehlgeschlagen.')
    }
    const url = URL.createObjectURL(await res.blob())
    if (tab) {
      tab.location.href = url
    } else {
      window.location.href = url
    }
    setTimeout(() => URL.revokeObjectURL(url), 60_000)
  } catch (error) {
    tab?.close()
    throw error
  }
}

/** a picture from sms-api (e.g. a signature) as an object URL for <img>, and when it was signed; the caller revokes the URL */
export async function apiImage (path: string): Promise<{ url: string, signedAt: string }> {
  const token = await accessToken()
  const res = await trackedFetch(`/api${path}`, { headers: authHeaders(token) })
  if (!res.ok) {
    const body = await res.json().catch(() => ({}))
    throw failure(res.status, body, 'Das Bild lässt sich nicht öffnen.')
  }
  return { url: URL.createObjectURL(await res.blob()), signedAt: res.headers.get('x-signed-at') ?? '' }
}
