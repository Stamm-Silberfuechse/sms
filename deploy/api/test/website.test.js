import assert from 'node:assert/strict'
import test from 'node:test'
import Fastify from 'fastify'
import { HttpError } from '../src/errors.js'
import website, { eventRange, tokenHash } from '../src/routes/website.js'

const TOKEN = `smsw_${'a'.repeat(64)}`

/** the routes with a fake database: one valid token for organization "org" */
async function server () {
  const queries = []
  const db = { asService: async fn => fn((strings, ...values) => {
    const text = strings.join('?')
    queries.push({ text, values })
    if (text.includes('api_tokens')) {
      return Promise.resolve(values[0] === tokenHash(TOKEN) ? [{ organization_id: 'org' }] : [])
    }
    if (text.includes('website_data')) {
      return Promise.resolve([{ d: { organization: { name: 'Stamm' }, kinds: [], groups: [{ id: 'g', parent_id: null, name: 'Trupp', kind: 'trupp', leaders: ['Bella'], meeting: 'Mo' }], positions: [] } }])
    }
    if (text.includes('website_events')) {
      return Promise.resolve([{ e: [{ title: 'Fest' }] }])
    }
    return Promise.resolve([{ c: [] }])
  }) }
  const app = Fastify()
  app.setErrorHandler((error, _req, reply) => reply.code(error instanceof HttpError ? error.status : 500).send({ error: error.message }))
  await app.register(website, { db })
  return { app, queries }
}

test('without a valid token there is nothing', async () => {
  const { app } = await server()
  for (const authorization of [undefined, 'Bearer nope', `Bearer smsw_${'b'.repeat(64)}`]) {
    const res = await app.inject({ url: '/api/website/v1/all', headers: authorization ? { authorization } : {} })
    assert.equal(res.statusCode, 401, String(authorization))
  }
})

test('with the token: everything in one answer, never cached', async () => {
  const { app, queries } = await server()
  const res = await app.inject({ url: '/api/website/v1/all', headers: { authorization: `Bearer ${TOKEN}` } })
  assert.equal(res.statusCode, 200)
  assert.equal(res.headers['cache-control'], 'no-store')
  const body = res.json()
  assert.equal(body.organization.name, 'Stamm')
  assert.deepEqual(body.events, [{ title: 'Fest' }])
  assert.ok(queries.some(q => q.text.includes('website_data') && q.values[0] === 'org'), 'the organization of the token')
  assert.equal(queries.some(q => q.values.includes(TOKEN)), false, 'the token itself never reaches the database')
})

test('the org chart lists groups only with their leaders', async () => {
  const { app } = await server()
  const res = await app.inject({ url: '/api/website/v1/org-chart', headers: { authorization: `Bearer ${TOKEN}` } })
  assert.deepEqual(res.json().groups, [{ id: 'g', parent_id: null, name: 'Trupp', kind: 'trupp', leaders: ['Bella'] }])
})

test('the period of the events', () => {
  const now = new Date('2026-11-15T10:00:00Z')
  const def = eventRange({}, now)
  assert.equal(def.start.toISOString(), '2026-11-15T00:00:00.000Z')
  assert.equal(def.end.toISOString(), '2027-11-15T00:00:00.000Z')
  assert.equal(eventRange({ from: '2026-01-01', to: '2026-12-31' }, now).end.toISOString(), '2026-12-31T00:00:00.000Z')
  assert.throws(() => eventRange({ from: 'gestern' }, now), HttpError)
  assert.throws(() => eventRange({ from: '2026-05-01', to: '2026-04-01' }, now), HttpError)
  assert.throws(() => eventRange({ from: '2020-01-01', to: '2026-01-01' }, now), HttpError)
})
