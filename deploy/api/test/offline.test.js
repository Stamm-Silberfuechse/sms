import assert from 'node:assert/strict'
import test from 'node:test'
import Fastify from 'fastify'
import { HttpError } from '../src/errors.js'
import offline, { deviceLabel, openBundle } from '../src/routes/offline.js'
import { sealRegistration } from '../src/routes/sensitive.js'
import { context, createVault, sealObject } from '../src/vault.js'

const ORG = '11111111-1111-4111-8111-111111111111'
const EVENT = '33333333-3333-4333-8333-333333333333'
const vault = createVault({ key: 'key-one' })

function sealedBundle () {
  return {
    id: 'b1', organization_id: ORG, event: { id: EVENT, title: 'Lager' }, fields: [],
    participants: [
      { person_id: 'kim', first_name: 'Kim', photo_path: 'org/kim.jpg', health: sealObject(vault, { allergies: 'Nüsse' }, { org: ORG, section: 'health', row: 'person:kim' }), registration: null },
      { first_name: 'Gast', photo_path: null, health: {}, registration: { id: 'r1', ...sealRegistration(vault, ORG, 'r1', { diet: 'vegetarisch', allergies: '', answers: {} }) } },
    ],
  }
}

/** the route with a fake database (the bundle above, or the database's error) and a fake storage */
async function server ({ error } = {}) {
  const logged = []
  const db = {
    asUser: async (_claims, fn) => fn(() => (error ? Promise.reject(error) : Promise.resolve([{ bundle: sealedBundle() }]))),
    logEvent: async (...args) => logged.push(args),
  }
  const app = Fastify()
  app.addHook('onRequest', async req => {
    req.claims = { sub: 'acc' }
  })
  app.setErrorHandler((e, _req, reply) => reply.code(e instanceof HttpError ? e.status : (e.code === '42501' ? 403 : 500)).send({ error: e.message }))
  await app.register(offline, { db, vault, storageUrl: 'https://storage.invalid', serviceKey: 'k' })
  return { app, logged }
}

test('the bundle comes opened, without storage paths, and the download is logged', async t => {
  const requested = []
  t.mock.method(globalThis, 'fetch', async url => {
    requested.push(String(url))
    return new Response(Buffer.from('jpeg'), { status: 200 })
  })
  const { app, logged } = await server()
  const res = await app.inject({ method: 'POST', url: `/api/offline/events/${EVENT}/bundle`, payload: { device: 'Pixel <script>' } })
  assert.equal(res.statusCode, 200)
  const body = res.json()
  assert.equal(body.participants[0].health.allergies, 'Nüsse')
  assert.equal(body.participants[1].registration.diet, 'vegetarisch')
  assert.equal(body.participants[0].photo, `data:image/jpeg;base64,${Buffer.from('jpeg').toString('base64')}`)
  assert.equal(body.participants[1].photo, null)
  assert.ok(!JSON.stringify(body).includes('photo_path'), 'no storage paths')
  assert.deepEqual(requested, ['https://storage.invalid/object/avatars/org/kim-sm.jpg'], 'only the small copy')
  assert.equal(logged.length, 1)
  assert.equal(logged[0][2], 'offline.download')
  assert.equal(logged[0][5].device, 'Pixel script')
})

test('outside the window or without leading: the database says no', async () => {
  const window = await server({ error: Object.assign(new Error('Die Fahrtenmappe gibt es nur vom Tag vor bis zum Tag nach dem Termin.'), { code: 'P0001' }) })
  const res = await window.app.inject({ method: 'POST', url: `/api/offline/events/${EVENT}/bundle`, payload: {} })
  assert.equal(res.statusCode, 409)
  assert.match(res.json().error, /Tag vor/)
  assert.equal(window.logged.length, 0, 'nothing logged')
  const notLeader = await server({ error: Object.assign(new Error('nur für die Leitung'), { code: '42501' }) })
  assert.equal((await notLeader.app.inject({ method: 'POST', url: `/api/offline/events/${EVENT}/bundle`, payload: {} })).statusCode, 403)
  assert.equal((await notLeader.app.inject({ method: 'POST', url: '/api/offline/events/nope/bundle', payload: {} })).statusCode, 400)
})

test('values sealed with another key come out empty, not as an error', () => {
  const other = createVault({ key: 'key-two' })
  const { bundle, unreadable } = openBundle(other, sealedBundle())
  assert.equal(unreadable, 1)
  assert.equal(bundle.participants[0].health.allergies, undefined)
})

test('device labels keep only plain text', () => {
  assert.equal(deviceLabel('iPhone · Safari (iOS 18)'), 'iPhone · Safari (iOS 18)')
  assert.equal(deviceLabel('<img src=x onerror=alert(1)>'), 'img srcx onerroralert(1)')
  assert.equal(deviceLabel('x'.repeat(300)).length, 120)
})

/** the incident routes with a fake database: `allowed` says whether the user leads the event directly */
async function incidentServer ({ allowed = true } = {}) {
  const inserted = []
  const logged = []
  const stored = [{ id: 'i1', person_id: null, registration_id: null, person_name: 'Kim', occurred_at: '2026-06-01T10:00:00Z',
    note: vault.seal('Knie aufgeschürft, Pflaster', context(ORG, 'health', 'incident', 'incident:i1')) }]
  const db = {
    asUser: async (_claims, fn) => fn(strings => {
      const text = strings.join('?')
      if (text.includes('offline_allowed')) {
        return Promise.resolve([{ organization_id: ORG, title: 'Lager', allowed }])
      }
      return Promise.resolve(text.includes('event_incidents') ? stored : [])
    }),
    asService: async (fn, actor) => fn((strings, ...values) => {
      inserted.push({ text: strings.join('?'), values, actor })
      return Promise.resolve([{ id: values[0] }])
    }),
    logEvent: async (...args) => logged.push(args),
  }
  const app = Fastify()
  app.addHook('onRequest', async req => {
    req.claims = { sub: 'acc' }
  })
  app.setErrorHandler((e, _req, reply) => reply.code(e instanceof HttpError ? e.status : 500).send({ error: e.message }))
  await app.register(offline, { db, vault, storageUrl: 'https://storage.invalid', serviceKey: 'k' })
  return { app, inserted, logged }
}

test('incidents: read opened and logged, written sealed, only by the direct leaders', async () => {
  const { app, inserted, logged } = await incidentServer()
  const list = await app.inject({ url: `/api/offline/events/${EVENT}/incidents` })
  assert.equal(list.statusCode, 200)
  assert.equal(list.json()[0].text, 'Knie aufgeschürft, Pflaster')
  assert.ok(!JSON.stringify(list.json()).includes('enc:v'), 'no sealed values go out')
  assert.equal(logged.length, 1)

  const id = '44444444-4444-4444-8444-444444444444'
  const res = await app.inject({ method: 'POST', url: `/api/offline/events/${EVENT}/incidents`,
    payload: { id, person_name: 'Kim', occurred_at: '2026-06-01T12:00:00Z', text: 'Zecke entfernt' } })
  assert.equal(res.statusCode, 200)
  assert.equal(inserted.length, 1)
  assert.equal(inserted[0].actor, 'acc', 'written on behalf of the user')
  const note = inserted[0].values.find(v => typeof v === 'string' && v.startsWith('enc:v2:'))
  assert.ok(note, 'the text is sealed')
  assert.ok(!inserted[0].values.includes('Zecke entfernt'), 'never in clear text')
  assert.equal(vault.open(note, context(ORG, 'health', 'incident', `incident:${id}`)), 'Zecke entfernt')
  assert.throws(() => vault.open(note, context(ORG, 'health', 'incident', 'incident:other')), /cannot be decrypted/, 'bound to its incident')

  for (const payload of [{ id, occurred_at: '2026-06-01T12:00:00Z', text: '' }, { id: 'x', occurred_at: '2026-06-01', text: 'a' },
    { id, occurred_at: 'gestern', text: 'a' }, { id, occurred_at: '2026-06-01', text: 'a'.repeat(4001) }]) {
    assert.equal((await app.inject({ method: 'POST', url: `/api/offline/events/${EVENT}/incidents`, payload })).statusCode, 400, JSON.stringify(payload).slice(0, 60))
  }

  const other = await incidentServer({ allowed: false })
  assert.equal((await other.app.inject({ url: `/api/offline/events/${EVENT}/incidents` })).statusCode, 403)
  assert.equal((await other.app.inject({ method: 'POST', url: `/api/offline/events/${EVENT}/incidents`, payload: { id, occurred_at: '2026-06-01', text: 'a' } })).statusCode, 403)
  assert.equal(other.inserted.length, 0)
})
