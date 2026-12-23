import { describe, expect, it } from 'vitest'
import { encodeMetadata, retryable, TusError, tusUpload } from './tus'

/** an in-memory tus server; `fail` decides per request whether the connection breaks */
function server (opts: { fail?: (method: string, n: number) => boolean, lose?: boolean } = {}) {
  const uploads = new Map<string, { length: number, data: number[] }>()
  const log: string[] = []
  let n = 0
  const fetchImpl = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const method = init!.method!
    const headers = new Headers(init!.headers)
    const url = String(input)
    log.push(`${method} ${url.replace('https://sms.example', '')}`)
    n++
    expect(headers.get('Tus-Resumable')).toBe('1.0.0')
    expect(headers.get('authorization')).toBe(`Bearer t${n}`)
    if (opts.fail?.(method, n)) {
      throw new TypeError('Failed to fetch')
    }
    if (method === 'POST') {
      const id = `u${uploads.size + 1}`
      uploads.set(id, { length: Number(headers.get('Upload-Length')), data: [] })
      return new Response(null, { status: 201, headers: { Location: `/storage/v1/upload/resumable/${id}` } })
    }
    const id = url.split('/').at(-1)!
    const upload = uploads.get(id)
    if (!upload) {
      return new Response('not found', { status: 404 })
    }
    if (method === 'HEAD') {
      return new Response(null, { status: 200, headers: { 'Upload-Offset': String(upload.data.length) } })
    }
    if (Number(headers.get('Upload-Offset')) !== upload.data.length) {
      return new Response('offset', { status: 409 })
    }
    const chunk = new Uint8Array(await (init!.body as Blob).arrayBuffer())
    upload.data.push(...chunk)
    return new Response(null, { status: 204, headers: { 'Upload-Offset': String(upload.data.length) } })
  }) as typeof fetch
  return { fetchImpl, uploads, log }
}

function memoryStore () {
  const map = new Map<string, string>()
  return { getItem: (k: string) => map.get(k) ?? null, setItem: (k: string, v: string) => map.set(k, v), removeItem: (k: string) => map.delete(k), map }
}

const bytes = (n: number) => new Blob([new Uint8Array(Array.from({ length: n }, (_, i) => i % 251))])

function options (file: Blob, srv: ReturnType<typeof server>, extra = {}) {
  let token = 0
  return {
    endpoint: 'https://sms.example/storage/v1/upload/resumable',
    file,
    fingerprint: 'g:clip.mp4',
    metadata: { bucketName: 'gallery', objectName: 'o/g/x.mp4' },
    headers: async () => ({ authorization: `Bearer t${++token}` }),
    chunkSize: 10,
    fetchImpl: srv.fetchImpl,
    store: memoryStore(),
    sleep: async () => {},
    ...extra,
  }
}

describe('resumable upload (tus)', () => {
  it('creates the upload and sends it in chunks, with a fresh token each time', async () => {
    const srv = server()
    const progress: number[] = []
    await tusUpload(options(bytes(25), srv, { onProgress: (sent: number) => progress.push(sent) }))
    expect(srv.uploads.get('u1')!.data).toEqual([...new Uint8Array(await bytes(25).arrayBuffer())])
    const patch = 'PATCH /storage/v1/upload/resumable/u1'
    expect(srv.log).toEqual(['POST /storage/v1/upload/resumable', patch, patch, patch])
    expect(progress).toEqual([0, 10, 20, 25])
  })

  it('a broken connection waits, asks how much arrived and goes on from there', async () => {
    // the 3rd request (second chunk) breaks off
    const srv = server({ fail: (method, n) => n === 3 })
    const store = memoryStore()
    const waits: number[] = []
    await tusUpload(options(bytes(25), srv, { store, sleep: async (ms: number) => {
      waits.push(ms)
    } }))
    expect(srv.uploads.get('u1')!.data.length).toBe(25)
    expect(srv.log.filter(l => l.startsWith('POST'))).toHaveLength(1)
    expect(srv.log).toContain('HEAD /storage/v1/upload/resumable/u1')
    expect(waits).toEqual([1000])
    expect(store.map.size).toBe(0)
  })

  it('a remembered upload continues after a reload; an unknown one starts over', async () => {
    const srv = server({ fail: (method, n) => n >= 3 && n < 100 })
    const store = memoryStore()
    await expect(tusUpload(options(bytes(25), srv, { store, maxAttempts: 2 }))).rejects.toBeInstanceOf(TusError)
    expect(store.map.get('sms-tus:g:clip.mp4')).toBe('https://sms.example/storage/v1/upload/resumable/u1')
    // later, the same file again
    const again = server()
    again.uploads.set('u1', { length: 25, data: [...srv.uploads.get('u1')!.data] })
    await tusUpload(options(bytes(25), again, { store }))
    expect(again.log[0]).toBe('HEAD /storage/v1/upload/resumable/u1')
    expect(again.log.filter(l => l.startsWith('PATCH'))).toHaveLength(2)
    expect(again.uploads.get('u1')!.data.length).toBe(25)
    // the server forgot it: a new upload
    const fresh = server()
    store.setItem('sms-tus:g:clip.mp4', 'https://sms.example/storage/v1/upload/resumable/gone')
    await tusUpload(options(bytes(5), fresh, { store }))
    expect(fresh.log.slice(0, 2)).toEqual(['HEAD /storage/v1/upload/resumable/gone', 'POST /storage/v1/upload/resumable'])
  })

  it('refusals are not retried, aborting stops at once', async () => {
    const tooBig = (async () => new Response('too large', { status: 413 })) as unknown as typeof fetch
    await expect(tusUpload({ ...options(bytes(5), server()), fetchImpl: tooBig })).rejects.toMatchObject({ status: 413 })
    const controller = new AbortController()
    controller.abort()
    const srv = server()
    const aborting = (async (input: RequestInfo | URL, init?: RequestInit) => {
      if (init?.signal?.aborted) {
        throw new DOMException('aborted', 'AbortError')
      }
      return srv.fetchImpl(input, init)
    }) as typeof fetch
    await expect(tusUpload({ ...options(bytes(5), srv), fetchImpl: aborting, signal: controller.signal })).rejects.toThrow('aborted')
  })

  it('encodes metadata as tus wants it', () => {
    expect(encodeMetadata({ bucketName: 'gallery', objectName: 'ä.mp4' })).toBe(`bucketName ${btoa('gallery')},objectName ${btoa('Ã¤.mp4')}`)
    expect(retryable(null) && retryable(503) && retryable(423) && retryable(409)).toBe(true)
    expect(retryable(413) || retryable(403) || retryable(400)).toBe(false)
  })
})
