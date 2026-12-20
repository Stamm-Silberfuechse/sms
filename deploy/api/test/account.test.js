import assert from 'node:assert/strict'
import { test } from 'node:test'
import Fastify from 'fastify'
import * as webpush from 'web-push'
import { createPush } from '../src/push.js'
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

test('push honours the login\'s preferences in its query', async () => {
  const queries = []
  const db = { asService: async fn => fn(Object.assign((strings, ...values) => {
    queries.push({ text: strings.join('?'), values })
    return Promise.resolve([])
  }, {})) }
  const push = createPush({ ...webpush.generateVAPIDKeys(), subject: 'mailto:a@b.c', db, log: { warn () {} } })
  await push.sendToAccounts(['a'], { title: 't' }, 'feed')
  const subs = queries.find(q => q.text.includes('push_subscriptions'))
  assert.match(subs.text, /account_preferences/)
  assert.ok(subs.values.includes('feed'))
})
