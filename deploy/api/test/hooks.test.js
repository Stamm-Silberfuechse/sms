import assert from 'node:assert/strict'
import test from 'node:test'
import { handleHook, hookMessage, hookRecipients, runHook } from '../src/hooks.js'

const log = { info () {}, warn () {}, error () {} }

/** a database that answers by the table in the query */
function fakeDb ({ hooks = [], roles = [], accounts = {}, org = { settings: { mail_senders: [{ name: 'Stamm', address: 'sms@example.org' }] } } }) {
  return {
    asService: async fn => fn((strings, ...values) => {
      const sql = strings.join('?')
      if (sql.includes('from public.hooks')) {
        return hooks
      }
      if (sql.includes('from public.roles')) {
        return roles.filter(r => values[1].includes(r.key) && r.authentik_group)
      }
      if (sql.includes('from public.organizations')) {
        return [org]
      }
      if (sql.includes('from public.accounts') && sql.includes('id = any')) {
        return values[0].filter(id => accounts[id]?.email).map(id => ({ email: accounts[id].email }))
      }
      if (sql.includes('from public.accounts')) {
        return accounts[values[0]] ? [accounts[values[0]]] : []
      }
      throw new Error(`unexpected query: ${sql}`)
    }),
  }
}

const authentik = {
  configured: true,
  groupMembers: async pk => ({ g1: [{ uuid: 'u1' }, { uuid: 'actor' }], g2: [{ uuid: 'u1' }, { uuid: 'u2' }] })[pk],
}
const roles = [{ key: 'fr', authentik_group: 'g1' }, { key: 'kasse', authentik_group: 'g2' }, { key: 'leer', authentik_group: null }]
const event = { type: 'hook', area: 'fundsachen', event: 'claimed', org: 'org', id: 'f1', title: 'Jacke', created_by: 'creator', by: 'actor' }
const hook = (extra = {}) => ({ id: 'h1', action: 'push', to_creator: false, to_actor: false, to_roles: [], note: '', ...extra })

test('texts per event', () => {
  const m = hookMessage('fundsachen', 'claimed', { title: 'Jacke', actor: 'Lea', id: 'f1' })
  assert.equal(m.title, 'Fundsache als abgeholt markiert: Jacke')
  assert.equal(m.body, 'Lea hat die Fundsache „Jacke“ als abgeholt markiert.')
  assert.equal(m.path, '/fundsachen?id=f1')
  assert.equal(hookMessage('fundsachen', 'deleted', { title: 'Jacke', id: 'f1' }).path, '', 'nothing to open after deleting')
  assert.match(hookMessage('fundsachen', 'created', { title: 'X' }).body, /^Jemand hat/)
  assert.equal(hookMessage('termine', 'created', { title: 'X' }), null)
})

test('recipients: creator, actor, roles; no duplicates; the actor is left out', async () => {
  const deps = { db: fakeDb({ roles }), authentik }
  assert.deepEqual(await hookRecipients(hook({ to_creator: true }), event, deps), ['creator'])
  assert.deepEqual(await hookRecipients(hook({ to_actor: true }), event, deps), [], 'nobody is told about their own action')
  assert.deepEqual(await hookRecipients(hook({ to_actor: true }), event, deps, { keepActor: true }), ['actor'], 'except in the test')
  assert.deepEqual((await hookRecipients(hook({ to_creator: true, to_roles: ['fr', 'kasse', 'leer'] }), event, deps)).toSorted(), ['creator', 'u1', 'u2'])
  assert.deepEqual(await hookRecipients(hook({ to_creator: true }), { ...event, by: 'creator' }, deps), [])
})

test('a push goes to the recipients with the hooks preference', async () => {
  const sent = []
  const push = { sendToAccounts: async (ids, payload, kind) => {
    sent.push({ ids, payload, kind })
    return ids.length
  } }
  const db = fakeDb({ roles, accounts: { actor: { name: 'Lea', email: 'lea@example.org' } } })
  const result = await runHook(hook({ to_creator: true }), event, { db, push, authentik, log })
  assert.deepEqual(result, { recipients: 1, sent: 1 })
  assert.deepEqual(sent[0].ids, ['creator'])
  assert.equal(sent[0].kind, 'hooks')
  assert.equal(sent[0].payload.body, 'Lea hat die Fundsache „Jacke“ als abgeholt markiert.')
  assert.equal(sent[0].payload.url, '/fundsachen?id=f1')
})

test('a mail goes to each address with a link', async () => {
  const mails = []
  const mailers = { forOrg: async () => ({ sendOne: async m => {
    mails.push(m)
  } }) }
  const db = fakeDb({ roles, accounts: { actor: { name: 'Lea' }, u1: { email: 'u1@example.org' }, u2: { email: 'u2@example.org' }, creator: {} } })
  const result = await runHook(hook({ action: 'mail', to_creator: true, to_roles: ['kasse'], note: 'Bitte abholen' }), event,
    { db, mailers, authentik, publicUrl: 'https://sms.example.org', push: {}, log })
  assert.deepEqual(result, { recipients: 3, sent: 2 }, 'the creator has no address')
  assert.deepEqual(mails.map(m => m.to).toSorted(), ['u1@example.org', 'u2@example.org'])
  assert.equal(mails[0].subject, 'Fundsache als abgeholt markiert: Jacke')
  assert.match(mails[0].text, /https:\/\/sms\.example\.org\/fundsachen\?id=f1/)
  assert.match(mails[0].text, /Bitte abholen/)
  assert.equal(mails[0].from.address, 'sms@example.org')
})

test('handleHook runs every enabled hook of the event', async () => {
  const sent = []
  const push = { sendToAccounts: async ids => {
    sent.push(ids)
    return ids.length
  } }
  const db = fakeDb({ hooks: [hook({ to_creator: true }), hook({ id: 'h2', to_roles: ['kasse'] })], roles })
  await handleHook(event, { db, push, authentik, log })
  assert.deepEqual(sent, [['creator'], ['u1', 'u2']])
})
