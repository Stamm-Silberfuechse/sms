import assert from 'node:assert/strict'
import { test } from 'node:test'
import Fastify from 'fastify'
import account from '../src/routes/account.js'

test('signing out everywhere ends the caller\'s own sessions only', async () => {
  const calls = []
  const authentik = {
    configured: true,
    userByUuid: async id => (id === 'me' ? { pk: 7, uuid: 'me', username: 'me@x' } : null),
    sessionsOf: async username => {
      calls.push(['sessionsOf', username])
      return [{ uuid: 's1' }, { uuid: 's2' }]
    },
    endSession: async id => calls.push(['endSession', id]),
  }
  const app = Fastify()
  app.addHook('onRequest', async req => {
    req.claims = { sub: 'me' }
  })
  await app.register(account, { authentik })
  const res = await app.inject({ method: 'POST', url: '/api/account/sessions/end' })
  assert.equal(res.json().ended, 2)
  assert.deepEqual(calls, [['sessionsOf', 'me@x'], ['endSession', 's1'], ['endSession', 's2']])
})

test('signing out everywhere is logged in every organization of the login, and a failing log does not undo it', async () => {
  const logged = []
  const authentik = {
    configured: true,
    userByUuid: async () => ({ pk: 7, uuid: 'me', username: 'me@x', name: 'Ich' }),
    sessionsOf: async () => [{ uuid: 's1' }],
    endSession: async () => {},
  }
  const db = {
    asUser: async (claims, fn) => fn(() => [{ id: 'org-a' }, { id: 'org-b' }]),
    logEvent: async (...args) => logged.push(args),
  }
  const app = Fastify()
  app.addHook('onRequest', async req => {
    req.claims = { sub: 'me' }
  })
  await app.register(account, { authentik, db })
  const res = await app.inject({ method: 'POST', url: '/api/account/sessions/end' })
  assert.equal(res.json().ended, 1)
  assert.deepEqual(logged, [
    ['org-a', 'me', 'sessions_end', 'account', 'Ich', { sessions: 1 }],
    ['org-b', 'me', 'sessions_end', 'account', 'Ich', { sessions: 1 }],
  ])

  const broken = Fastify()
  broken.addHook('onRequest', async req => {
    req.claims = { sub: 'me' }
  })
  const down = async () => {
    throw new Error('db down')
  }
  await broken.register(account, { authentik, db: { asUser: down, logEvent: down } })
  const res2 = await broken.inject({ method: 'POST', url: '/api/account/sessions/end' })
  assert.equal(res2.statusCode, 200)
})
