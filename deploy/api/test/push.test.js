import assert from 'node:assert/strict'
import test from 'node:test'
import * as webpush from 'web-push'
import { createPush, handleNotification, notificationRow, notifyRegistrations } from '../src/push.js'

const log = { info () {}, warn () {}, error () {} }

function deps ({ post, subs }) {
  const sent = []
  let call = 0
  return {
    sent,
    deps: {
      log,
      authentik: { configured: false },
      push: {
        sendToAccounts: async (ids, payload, kind) => {
          sent.push({ ids, payload, kind })
          return ids.length
        },
      },
      // first query: the post, second: the subscriptions
      db: { asService: async () => (call++ === 0 ? (post ? [post] : []) : subs) },
    },
  }
}

test('a feed post goes to the subscribers except the author', async () => {
  const { sent, deps: d } = deps({ post: { body: 'Wir sind angekommen!', title: 'Großfahrt', photos: 0 }, subs: [{ account_id: 'a' }, { account_id: 'author' }, { account_id: 'b' }] })
  await handleNotification({ type: 'feed_post', post_id: 'p', event_id: 'e', by: 'author' }, d)
  assert.deepEqual(sent[0].ids, ['a', 'b'])
  assert.equal(sent[0].payload.title, 'Neu: Großfahrt')
  assert.equal(sent[0].payload.body, 'Wir sind angekommen!')
  assert.equal(sent[0].payload.url, '/termine/e/feed')
  assert.equal(sent[0].kind, 'feed', 'the login\'s "no feed push" choice applies')
})

test('long texts are shortened and photo-only posts say so', async () => {
  const long = deps({ post: { body: 'x'.repeat(300), title: 'T', photos: 0 }, subs: [{ account_id: 'a' }] })
  await handleNotification({ type: 'feed_post', post_id: 'p', event_id: 'e', by: 'z' }, long.deps)
  assert.equal(long.sent[0].payload.body.length, 118)
  const photos = deps({ post: { body: '  ', title: 'T', photos: 2 }, subs: [{ account_id: 'a' }] })
  await handleNotification({ type: 'feed_post', post_id: 'p', event_id: 'e', by: 'z' }, photos.deps)
  assert.equal(photos.sent[0].payload.body, 'Neue Fotos')
})

test('a deleted post sends nothing', async () => {
  const { sent, deps: d } = deps({ post: null, subs: [] })
  await handleNotification({ type: 'feed_post', post_id: 'p', event_id: 'e', by: 'z' }, d)
  assert.equal(sent.length, 0)
})

/** fakes for notifyRegistrations: Authentik groups, the notices table, the roles */
function registrationDeps ({ pending, known = [], approvers = ['boss'], superusers = [] }) {
  const sent = []
  const inserted = []
  const users = Object.fromEntries(pending.map(u => [u.uuid, u]))
  return {
    sent, inserted,
    deps: {
      log,
      push: { sendToAccounts: async (ids, payload) => (sent.push({ ids, payload }), ids.length) },
      authentik: {
        configured: true,
        groupByName: async () => ({ pk: 'pending' }),
        groupMembers: async pk => (pk === 'pending' ? Object.values(users) : approvers.map(uuid => ({ uuid }))),
        superusers: async () => superusers.map(uuid => ({ uuid })),
      },
      db: {
        asService: async fn => fn((strings, ...values) => {
          const text = strings.join('?')
          if (/from public\.registration_notices/.test(text)) {
            return Promise.resolve(known.map(id => ({ id })))
          }
          if (/insert into public\.registration_notices/.test(text)) {
            inserted.push(...values[0])
            return Promise.resolve([])
          }
          if (/from public\.roles/.test(text)) {
            return Promise.resolve([{ authentik_group: 'role-group' }])
          }
          return Promise.resolve([])
        }),
      },
    },
  }
}
const MARKER = '00000000-0000-0000-0000-000000000000'
const paula = { uuid: 'u-paula', name: 'Paula Muster', email: 'paula@example.org' }

test('the first run only records the waiting registrations', async () => {
  const { sent, inserted, deps: d } = registrationDeps({ pending: [paula] })
  assert.equal(await notifyRegistrations(d), 0)
  assert.deepEqual(sent, [])
  assert.deepEqual(inserted.toSorted(), [MARKER, 'u-paula'].toSorted())
})

test('a new registration goes to those who may approve, once', async () => {
  const { sent, inserted, deps: d } = registrationDeps({ pending: [paula], known: [MARKER], approvers: ['boss', 'stafue'], superusers: ['webmaster', 'boss'] })
  assert.equal(await notifyRegistrations(d), 1)
  assert.deepEqual(sent[0].ids, ['boss', 'stafue', 'webmaster'], 'roles that may approve, and the administrators, each once')
  assert.equal(sent[0].payload.title, 'Neue Registrierung')
  assert.match(sent[0].payload.body, /Paula Muster \(paula@example\.org\)/)
  assert.equal(sent[0].payload.url, '/verwaltung/zugaenge?tab=freischaltungen')
  assert.deepEqual(inserted, ['u-paula'])
  const again = registrationDeps({ pending: [paula], known: [MARKER, 'u-paula'] })
  assert.equal(await notifyRegistrations(again.deps), 0)
  assert.deepEqual(again.sent, [], 'already announced')
})

test('administrators and technical accounts are not announced', async () => {
  const { sent, deps: d } = registrationDeps({ pending: [{ uuid: 'su', name: 'Su', email: 'su@x', is_superuser: true }, { uuid: 'bot', name: 'Bot', email: 'b@x', type: 'service_account' }], known: [MARKER] })
  assert.equal(await notifyRegistrations(d), 0)
  assert.deepEqual(sent, [])
})

/** a fake database for createPush: records the queries, answers the insert and the subscription lookup */
function pushDb ({ accounts = [], subs = [] } = {}) {
  const queries = []
  return {
    queries,
    db: { asService: async fn => fn((strings, ...values) => {
      const text = strings.join('?')
      queries.push({ text, values })
      if (text.includes('insert into public.notifications')) {
        return Promise.resolve(accounts.map((a, i) => ({ id: `n${i}`, account_id: a })))
      }
      if (text.includes('from public.push_subscriptions')) {
        return Promise.resolve(subs)
      }
      return Promise.resolve([])
    }) },
  }
}

test('every notification lands in the notification center, also without push keys', async () => {
  const { db, queries } = pushDb({ accounts: ['a', 'b'] })
  const push = createPush({ db, log })
  const sent = await push.sendToAccounts(['a', 'b', 'a', null], { title: 'Dein Feedback', body: 'Erledigt', url: '/konto', topic: 'ticket' })
  assert.equal(sent, 0, 'no device without keys')
  const insert = queries.find(q => q.text.includes('insert into public.notifications'))
  assert.ok(insert, 'stored')
  assert.deepEqual(insert.values.at(-1), ['a', 'b'], 'once per login')
  assert.ok(insert.values.includes('ticket') && insert.values.includes('/konto'))
  assert.equal(queries.some(q => q.text.includes('push_subscriptions')), false, 'no push lookup without keys')
})

test('stored rows keep the limits and only addresses of this app', () => {
  assert.deepEqual(notificationRow({ title: '  Hallo ', body: 'x'.repeat(1200), url: 'https://evil.example/', topic: 'feed' }),
    { topic: 'feed', title: 'Hallo', body: `${'x'.repeat(999)}…`, url: '' })
  assert.equal(notificationRow({ title: '', url: '//evil.example' }).title, 'SMS')
  assert.equal(notificationRow({ title: 't', url: '//evil.example' }).url, '')
  assert.equal(notificationRow({ title: 't', url: '/termine/1/feed' }).url, '/termine/1/feed')
})

test('a push carries the id of its notification', async () => {
  const { db } = pushDb({ accounts: ['a'], subs: [{ id: 's', account_id: 'a', endpoint: 'https://push.example/x', p256dh: 'k', auth: 'z' }] })
  const sentBodies = []
  const send = async (_sub, body) => {
    sentBodies.push(JSON.parse(body))
  }
  const push = createPush({ ...webpush.generateVAPIDKeys(), db, log, send })
  assert.equal(await push.sendToAccounts(['a'], { title: 'T', body: 'B', url: '/', topic: 'announcement' }), 1)
  assert.deepEqual(sentBodies, [{ title: 'T', body: 'B', url: '/', id: 'n0' }])
})

test('a booking waiting for approval goes to the approvers, not to who submitted it', async () => {
  const sent = []
  let call = 0
  const d = {
    log,
    authentik: { configured: true, groupMembers: async () => [{ uuid: 'stafue-1' }, { uuid: 'kasse-1' }] },
    push: { sendToAccounts: async (ids, payload) => sent.push({ ids, payload }) },
    db: { asService: async () => (call++ === 0 ? [{ text: 'Zeltkauf', amount_cents: 123_456 }] : [{ authentik_group: 'g' }]) },
  }
  await handleNotification({ type: 'ledger_pending', entry_id: 'e', organization_id: 'o', by: 'kasse-1' }, d)
  assert.deepEqual(sent[0].ids, ['stafue-1'])
  assert.equal(sent[0].payload.title, 'Buchung wartet auf Freigabe')
  assert.match(sent[0].payload.body, /Zeltkauf \(1\.234,56\s€\)/)
  assert.equal(sent[0].payload.url, '/kassenbuch')
})

test('the decision on a booking goes back to who submitted it, with the reason', async () => {
  const sent = []
  const d = { log, push: { sendToAccounts: async (ids, payload) => sent.push({ ids, payload }) }, db: { asService: async () => [{ text: 'Zeltkauf', reject_note: 'Beleg fehlt' }] } }
  await handleNotification({ type: 'ledger_decided', entry_id: 'e', decision: 'rejected', to: 'kasse-1' }, d)
  assert.deepEqual(sent[0].ids, ['kasse-1'])
  assert.equal(sent[0].payload.title, 'Buchung zurückgewiesen')
  assert.equal(sent[0].payload.body, 'Zeltkauf: Beleg fehlt')
  await handleNotification({ type: 'ledger_decided', entry_id: 'e', decision: 'approved', to: 'kasse-1' }, d)
  assert.equal(sent[1].payload.title, 'Buchung freigegeben')
})

test('a claim moves on: the next person to act is told, the claimant hears the result', async () => {
  const sent = []
  const d = {
    log,
    authentik: { configured: true, groupMembers: async () => [{ uuid: 'kasse-1' }, { uuid: 'helper-1' }] },
    push: { sendToAccounts: async (ids, payload) => sent.push({ ids, payload }) },
    db: { asService: async fn => fn(async strings => (strings.join('?').includes('from public.ledger_claims') ? [{ title: 'Zeltheringe', claimant_name: 'Helfer', status_note: 'Kein Beleg' }] : [{ authentik_group: 'g' }])) },
  }
  const event = status => ({ type: 'ledger_claim', claim_id: 'c', status, organization_id: 'o', to: 'helper-1', by: 'someone' })
  await handleNotification(event('submitted'), d)
  assert.deepEqual(sent[0].ids, ['kasse-1'], 'the claimant is not told about their own claim')
  assert.equal(sent[0].payload.title, 'Neue Auslage zur Prüfung')
  await handleNotification(event('rejected'), d)
  assert.deepEqual(sent[1].ids, ['helper-1'])
  assert.equal(sent[1].payload.body, 'Zeltheringe: Kein Beleg')
  await handleNotification(event('paid'), d)
  assert.equal(sent[2].payload.title, 'Deine Auslage ist erstattet')
})
