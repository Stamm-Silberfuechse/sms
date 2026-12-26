import assert from 'node:assert/strict'
import test from 'node:test'
import * as webpush from 'web-push'
import { channelsFor, createPush, DEFAULTS, notificationMailText, notificationRow, notifyRegistrations } from '../src/push.js'

const log = { info () {}, warn () {}, error () {} }

/** fakes for notifyRegistrations: Authentik groups, the notices table, the roles */
function registrationDeps ({ pending, known = [], approvers = ['boss'], superusers = [] }) {
  const sent = []
  const inserted = []
  const users = Object.fromEntries(pending.map(u => [u.uuid, u]))
  return {
    sent, inserted,
    deps: {
      log,
      push: { deliver: async (ids, payload, kind) => (sent.push({ ids, payload, kind }), { pushed: ids.length, mailed: 0 }) },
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
  assert.equal(sent[0].kind, 'tasks')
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

/** a fake database for createPush: records the queries, answers the insert, the logins' choices and the subscription lookup */
function pushDb ({ accounts = [], subs = [], prefs = {}, sender = { name: 'Stamm', address: 'sms@example.org' } } = {}) {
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
        return Promise.resolve(subs.filter(sub => values[0].includes(sub.account_id)))
      }
      if (text.includes('left join public.account_preferences')) {
        return Promise.resolve(accounts.map(id => ({ id, email: `${id}@example.org`, prefs: prefs[id] ?? {} })))
      }
      if (text.includes('from public.organizations')) {
        return Promise.resolve(sender ? [{ id: 'org', sender }] : [])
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

test('channels: the defaults, the stored choices, the master switch', () => {
  assert.deepEqual(channelsFor({}, 'tasks'), { push: true, mail: false }, 'no mails unless chosen (#69)')
  assert.deepEqual(channelsFor({}, 'feed'), { push: true, mail: false }, 'no feed mails unless chosen')
  assert.deepEqual(channelsFor({ 'mail:feed': true, 'push:feed': false }, 'feed'), { push: false, mail: true })
  assert.deepEqual(channelsFor({ 'push': false, 'mail:hooks': true }, 'hooks'), { push: false, mail: true }, 'the master switch stops pushes only')
  assert.deepEqual(channelsFor({}, 'test'), { push: true, mail: false }, 'other kinds never go out as a mail')
  assert.deepEqual(channelsFor({ push: false }, 'test'), { push: false, mail: false })
  assert.ok(Object.values(DEFAULTS.mail).every(on => !on), 'every mail is off at first')
})

test('one notification, then push and mail as each login chose', async () => {
  const subs = [{ id: 's1', account_id: 'a', endpoint: 'https://push.example/a', p256dh: 'k', auth: 'z' }, { id: 's2', account_id: 'b', endpoint: 'https://push.example/b', p256dh: 'k', auth: 'z' }]
  const { db, queries } = pushDb({ accounts: ['a', 'b'], subs, prefs: { a: { 'mail:hooks': false }, b: { 'push:hooks': false, 'mail:hooks': true } } })
  const pushed = []
  const mails = []
  const mailers = { forOrg: async org => ({ sendOne: async m => mails.push({ org, ...m }) }) }
  const push = createPush({ ...webpush.generateVAPIDKeys(), db, log, send: async sub => pushed.push(sub.endpoint), mailers, publicUrl: 'https://sms.example.org/' })
  const result = await push.deliver(['a', 'b'], { title: 'Neue Fundsache: Jacke', body: 'Von Lea S.', url: '/fundsachen?id=f1', topic: 'hook' }, 'hooks', { org: 'org' })
  assert.deepEqual(result, { stored: 2, pushed: 1, mailed: 1 })
  assert.equal(queries.filter(q => q.text.includes('insert into public.notifications')).length, 1, 'stored once for both')
  assert.deepEqual(pushed, ['https://push.example/a'], 'b switched off pushes for hooks')
  assert.equal(mails.length, 1)
  assert.equal(mails[0].to, 'b@example.org', 'a switched off mails for hooks')
  assert.equal(mails[0].org, 'org')
  assert.equal(mails[0].subject, 'Neue Fundsache: Jacke')
  assert.match(mails[0].text, /https:\/\/sms\.example\.org\/fundsachen\?id=f1/)
  assert.match(mails[0].text, /https:\/\/sms\.example\.org\/konto/)
  assert.equal(mails[0].from.address, 'sms@example.org')
})

test('no sender, no mail; the notification is stored anyway', async () => {
  const { db } = pushDb({ accounts: ['a'], sender: null, prefs: { a: { 'mail:tasks': true } } })
  const mailers = { forOrg: async () => ({ sendOne: async () => assert.fail('no mail without a sender') }) }
  const push = createPush({ db, log, mailers })
  assert.deepEqual(await push.deliver(['a'], { title: 'T' }, 'tasks'), { stored: 1, pushed: 0, mailed: 0 })
})

test('the mail text: the notification, the link, where to change it', () => {
  const text = notificationMailText({ title: 'T', body: 'Zeile', url: '/x' }, 'https://sms.example.org')
  const [first, second] = text.split('\n\n', 2)
  assert.equal(first, 'Zeile')
  assert.equal(second, 'https://sms.example.org/x')
  assert.match(text, /Mein Konto/)
})
