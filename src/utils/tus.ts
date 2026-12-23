// Resumable uploads (tus 1.0, https://tus.io) to Supabase Storage's endpoint /storage/v1/upload/resumable, for large files on
// bad connections (videos at camp, #4). A small client of our own instead of tus-js-client: create, upload in chunks, and on a
// broken connection wait, ask the server how much arrived (HEAD) and go on from there. The upload address is remembered per
// file (localStorage), so picking the same file again after a reload continues where it stopped.

export interface TusStore {
  getItem: (key: string) => string | null
  setItem: (key: string, value: string) => void
  removeItem: (key: string) => void
}

export interface TusUploadOptions {
  /** the creation endpoint, e.g. https://…/storage/v1/upload/resumable */
  endpoint: string
  file: Blob
  /** Upload-Metadata (Supabase: bucketName, objectName, contentType, cacheControl) */
  metadata: Record<string, string>
  /** headers for every request, asked anew each time (access tokens expire during long uploads) */
  headers: () => Promise<Record<string, string>>
  /** the key under which the upload address is remembered */
  fingerprint: string
  chunkSize?: number
  onProgress?: (sent: number, total: number) => void
  signal?: AbortSignal
  /** waits in ms between attempts after a failure; the last one repeats until `maxAttempts` failures in a row */
  retryDelays?: number[]
  maxAttempts?: number
  fetchImpl?: typeof fetch
  store?: TusStore | null
  sleep?: (ms: number, signal?: AbortSignal) => Promise<void>
}

export class TusError extends Error {
  constructor (message: string, readonly status: number | null, readonly body = '') {
    super(message)
  }
}

const TUS = { 'Tus-Resumable': '1.0.0' }
const DEFAULT_DELAYS = [1000, 3000, 5000, 10_000, 20_000, 30_000, 60_000]

function base64 (text: string): string {
  const bytes = new TextEncoder().encode(text)
  let binary = ''
  for (const b of bytes) {
    binary += String.fromCodePoint(b)
  }
  return btoa(binary)
}

export function encodeMetadata (metadata: Record<string, string>): string {
  return Object.entries(metadata).map(([key, value]) => `${key} ${base64(value)}`).join(',')
}

function defaultStore (): TusStore | null {
  try {
    return globalThis.localStorage ?? null
  } catch {
    return null
  }
}

function defaultSleep (ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(done, ms)
    // back online: try at once
    const online = () => done()
    globalThis.addEventListener?.('online', online)
    const abort = () => {
      clearTimeout(timer)
      globalThis.removeEventListener?.('online', online)
      reject(signal!.reason ?? new DOMException('Abgebrochen', 'AbortError'))
    }
    signal?.addEventListener('abort', abort, { once: true })
    function done () {
      clearTimeout(timer)
      globalThis.removeEventListener?.('online', online)
      signal?.removeEventListener('abort', abort)
      resolve()
    }
  })
}

/** may a failed request be tried again? (network errors, server errors, a locked upload, too many requests) */
export function retryable (status: number | null): boolean {
  return status === null || status === 409 || status === 423 || status === 429 || status >= 500
}

function remembered (store: TusStore | null, key: string): string | null {
  try {
    return store?.getItem(key) ?? null
  } catch {
    return null
  }
}

function remember (store: TusStore | null, key: string, value: string | null) {
  try {
    if (value === null) {
      store?.removeItem(key)
    } else {
      store?.setItem(key, value)
    }
  } catch {
    // not remembered: a reload starts over
  }
}

/** uploads the file, resuming a remembered upload of the same file; resolves when the server has all of it */
export async function tusUpload (options: TusUploadOptions): Promise<void> {
  const {
    endpoint, file, metadata, headers, fingerprint, onProgress, signal,
    chunkSize = 6 * 1024 * 1024, retryDelays = DEFAULT_DELAYS, maxAttempts = 30,
  } = options
  const fetcher = options.fetchImpl ?? fetch
  const store = options.store === undefined ? defaultStore() : options.store
  const sleep = options.sleep ?? defaultSleep
  const key = `sms-tus:${fingerprint}`

  async function request (method: string, url: string, extra: Record<string, string>, body?: Blob): Promise<Response> {
    try {
      return await fetcher(url, { method, headers: { ...await headers(), ...TUS, ...extra }, body, signal })
    } catch (error) {
      if (signal?.aborted) {
        throw error
      }
      throw new TusError('Keine Verbindung zum Server', null)
    }
  }

  /** where the server stands with an upload: its offset, or null when it doesn't know it (any more) */
  async function offsetOf (url: string): Promise<number | null> {
    const res = await request('HEAD', url, {})
    if ([403, 404, 410].includes(res.status)) {
      return null
    }
    const value = Number(res.headers.get('Upload-Offset'))
    if (!res.ok || !Number.isFinite(value)) {
      throw new TusError('Upload-Stand nicht lesbar', res.status)
    }
    return value
  }

  async function create (): Promise<string> {
    const res = await request('POST', endpoint, { 'Upload-Length': String(file.size), 'Upload-Metadata': encodeMetadata(metadata) })
    const location = res.headers.get('Location')
    if (res.status !== 201 || !location) {
      // a conflict here means the file exists already: trying again won't help (unlike a conflict while uploading)
      throw new TusError(await res.text().catch(() => '') || 'Upload konnte nicht beginnen', res.status === 409 ? 400 : res.status)
    }
    return new URL(location, endpoint).toString()
  }

  let url = remembered(store, key)
  let offset = 0
  let failures = 0
  while (true) {
    try {
      if (url) {
        const known = await offsetOf(url)
        if (known === null) {
          url = null
          remember(store, key, null)
        } else {
          offset = known
        }
      }
      if (!url) {
        url = await create()
        offset = 0
        remember(store, key, url)
      }
      onProgress?.(offset, file.size)
      while (offset < file.size) {
        const chunk = file.slice(offset, offset + chunkSize)
        const res = await request('PATCH', url, { 'Upload-Offset': String(offset), 'Content-Type': 'application/offset+octet-stream' }, chunk)
        if (res.status !== 204) {
          throw new TusError(await res.text().catch(() => '') || 'Teil konnte nicht hochgeladen werden', res.status)
        }
        const next = Number(res.headers.get('Upload-Offset'))
        offset = Number.isFinite(next) && next > offset ? next : Math.min(file.size, offset + chunkSize)
        failures = 0
        onProgress?.(offset, file.size)
      }
      remember(store, key, null)
      return
    } catch (error) {
      if (signal?.aborted || !(error instanceof TusError) || !retryable(error.status) || ++failures >= maxAttempts) {
        throw error
      }
      await sleep(retryDelays[Math.min(failures - 1, retryDelays.length - 1)]!, signal)
    }
  }
}
