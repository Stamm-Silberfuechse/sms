// The device's offline store (#284/#285): one IndexedDB database "sms-offline". It holds only what the passkey protects
// (encrypted bundles and outbox entries) plus the list entries and the passkey's id. Deleted at logout.
const NAME = 'sms-offline'
const VERSION = 1
export const STORES = ['passkeys', 'bundles', 'outbox'] as const
export type Store = typeof STORES[number]
const KEYS: Record<Store, string> = { passkeys: 'accountId', bundles: 'id', outbox: 'id' }

let opening: Promise<IDBDatabase> | null = null

function request<T> (r: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    r.addEventListener('success', () => resolve(r.result))
    r.addEventListener('error', () => reject(r.error))
  })
}

function open (): Promise<IDBDatabase> {
  opening ??= new Promise<IDBDatabase>((resolve, reject) => {
    const r = indexedDB.open(NAME, VERSION)
    r.addEventListener('upgradeneeded', () => {
      for (const store of STORES) {
        if (!r.result.objectStoreNames.contains(store)) {
          r.result.createObjectStore(store, { keyPath: KEYS[store] })
        }
      }
    })
    r.addEventListener('success', () => {
      // another tab deletes the database (logout): let it
      r.result.addEventListener('versionchange', () => {
        r.result.close()
        opening = null
      })
      resolve(r.result)
    })
    r.addEventListener('error', () => {
      opening = null
      reject(r.error)
    })
  })
  return opening
}

async function tx<T> (store: Store, mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await open()
  return request(fn(db.transaction(store, mode).objectStore(store)))
}

export const getAll = <T>(store: Store) => tx(store, 'readonly', s => s.getAll()) as Promise<T[]>
export const get = <T>(store: Store, key: string) => tx(store, 'readonly', s => s.get(key)) as Promise<T | undefined>
export const put = (store: Store, value: unknown) => tx(store, 'readwrite', s => s.put(value)).then(() => undefined)
export const remove = (store: Store, key: string) => tx(store, 'readwrite', s => s.delete(key)).then(() => undefined)

/** everything offline on this device, e.g. at logout */
export async function deleteOfflineData (): Promise<void> {
  if (typeof indexedDB === 'undefined') {
    return
  }
  if (opening) {
    (await opening.catch(() => null))?.close()
    opening = null
  }
  await new Promise<void>(resolve => {
    const r = indexedDB.deleteDatabase(NAME)
    r.addEventListener('success', () => resolve())
    r.addEventListener('error', () => resolve())
    r.addEventListener('blocked', () => resolve())
  })
}
