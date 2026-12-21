import assert from 'node:assert/strict'
import { test } from 'node:test'
import { cleanupStorage } from '../src/storage-cleanup.js'

// a database that answers the three orphan queries by what they ask for
function fakeDb ({ objects = [], documents = [], receipts = [] }) {
  const tx = strings => {
    const sql = strings.join('?')
    if (sql.includes('organization_objects')) {
      return objects
    }
    if (sql.includes('document_orphans')) {
      return documents
    }
    return receipts
  }
  return { asService: fn => fn(tx) }
}

test('orphans of every bucket are removed in chunks of 100, counted with their sizes', async () => {
  const calls = []
  const fetchImpl = async (url, init) => {
    calls.push({ url, prefixes: JSON.parse(init.body).prefixes })
    return { ok: true }
  }
  const objects = Array.from({ length: 150 }, (_, i) => ({ bucket: 'media', name: `org/p${i}.jpg`, size: '10' }))
  const result = await cleanupStorage({
    db: fakeDb({ objects, documents: [{ name: 'org/person/file', size: 5 }] }),
    storageUrl: 'http://storage',
    serviceKey: 'key',
    org: 'org',
    fetchImpl,
  })
  assert.deepEqual(result, { removed: 151, bytes: 1505 })
  assert.deepEqual(calls.map(c => [c.url, c.prefixes.length]), [
    ['http://storage/object/media', 100], ['http://storage/object/media', 50], ['http://storage/object/documents', 1],
  ])
})

test('nothing to remove: no request', async () => {
  let called = false
  const result = await cleanupStorage({ db: fakeDb({}), storageUrl: 'x', serviceKey: 'k', org: 'o', fetchImpl: async () => {
    called = true
    return { ok: true }
  } })
  assert.deepEqual(result, { removed: 0, bytes: 0 })
  assert.equal(called, false)
})

test('a failing storage request stops with an error', async () => {
  await assert.rejects(cleanupStorage({
    db: fakeDb({ receipts: [{ name: 'org/r', size: 1 }] }), storageUrl: 'x', serviceKey: 'k', org: 'o', fetchImpl: async () => ({ ok: false }),
  }), /Aufräumen fehlgeschlagen/)
})
