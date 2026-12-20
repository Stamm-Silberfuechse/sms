import assert from 'node:assert/strict'
import { test } from 'node:test'
import Fastify from 'fastify'
import admin from '../src/routes/admin.js'

const ORG = '11111111-1111-4111-8111-111111111111'
const PENDING = 'pending-group'
const ROLE_GROUP = 'role-group'
const ACCESS = 'access-group'

function user (uuid, extra = {}) {
  return { pk: Math.floor(Math.random() * 1e6), uuid, username: `${uuid}@x`, name: `Name ${uuid}`, email: `${uuid}@example.org`, is_active: true,
    is_superuser: false, type: 'internal', groups: [], ...extra }
}

/** the app with a fake database and a fake Authentik; `calls` records what was written */
async function setup ({ allowed = true, linked = true, users = [], failOn = null, mailer = { dryRun: true }, accessGroup = '', pendingGroupName } = {}) {
  const calls = []
  const byUuid = new Map(users.map(u => [u.uuid, u]))
  const authentik = {
    configured: true,
    userByUuid: async id => byUuid.get(id) ?? null,
    userByEmail: async email => [...byUuid.values()].find(u => u.email === email) ?? null,
    groupByName: async name => {
      const groups = { [pendingGroupName ?? 'Pending Approval']: PENDING, 'Pending Approval:shared': 'shared-group', 'App Access': ACCESS }
      const pk = name === 'Pending Approval' && pendingGroupName ? groups['Pending Approval:shared'] : groups[name]
      return pk ? { pk, name } : null
    },
    groupMembers: async pk => users.filter(u => u.groups.includes(pk)),
    removeFromGroup: async (...a) => calls.push(['removeFromGroup', ...a]),
    addToGroup: async (...a) => calls.push(['addToGroup', ...a]),
    sessionsOf: async () => [{ uuid: 's1' }, { uuid: 's2' }],
    endSession: async id => calls.push(['endSession', id]),
    devicesOf: async () => [{ pk: 'd1', meta_model_name: 'authentik_stages_authenticator_totp.totpdevice' }],
    deleteDevice: async d => calls.push(['deleteDevice', d.pk]),
    createInvitation: async ({ email, ref }) => (calls.push(['createInvitation', ref]), { pk: 'inv1', expires: new Date(Date.now() + 86_400_000), link: `https://auth.example/if/flow/x/?itoken=${email}` }),
    deleteInvitation: async () => {},
  }
  const sqlLog = []
  const tx = (strings, ...values) => {
    const text = strings.join('?')
    sqlLog.push(text)
    if (failOn?.test(text)) {
      return Promise.reject(new Error('database failure'))
    }
    if (/app\.can/.test(text)) {
      return Promise.resolve([{ ok: Array.isArray(allowed) ? allowed.includes(values[1]) : allowed }])
    }
    if (/exists \(select 1 from public\.persons/.test(text)) {
      return Promise.resolve([{ linked, roles: [ROLE_GROUP] }])
    }
    if (/from public\.households where id/.test(text)) {
      return Promise.resolve([{ id: values[0], organization_id: ORG, name: 'Familie X' }])
    }
    if (/select key, name, authentik_group from public\.roles/.test(text)) {
      return Promise.resolve([{ key: 'stafue', name: 'Stammesführung', authentik_group: ROLE_GROUP }])
    }
    if (/from public\.persons p join public\.organizations/.test(text)) {
      return Promise.resolve([{ id: values[0], organization_id: ORG, first_name: 'Anna', last_name: 'A', account_id: null,
        org_name: 'Stamm', settings: { mail_senders: [{ name: 'Stamm', address: 'sms@example.org' }] } }])
    }
    return Promise.resolve([])
  }
  tx.json = v => v
  const events = []
  const db = { asUser: (claims, fn) => fn(tx), asService: fn => fn(tx), logEvent: async (...a) => events.push(a) }
  const app = Fastify()
  app.addHook('onRequest', async req => {
    req.claims = { sub: 'caller' }
  })
  await app.register(admin, { db, mailers: { forOrg: async () => mailer }, authentik, accessGroup, ...(pendingGroupName ? { pendingGroupName } : {}), storageUrl: '', serviceKey: '' })
  return { app, calls, sqlLog, events }
}

const post = (app, url, body) => app.inject({ method: 'POST', url, payload: { org: ORG, ...body } })

test('administrators, technical accounts and the caller are never touched from the app', async () => {
  const { app, calls } = await setup({ users: [
    user('su', { is_superuser: true }), user('bot', { type: 'service_account' }), user('akadmin-1', { username: 'akadmin' }), user('caller'),
  ] })
  for (const id of ['su', 'bot', 'akadmin-1', 'caller']) {
    for (const action of ['blocked', 'sessions/end', 'mfa/reset']) {
      const res = await post(app, `/api/admin/logins/${id}/${action}`, { blocked: true })
      assert.equal(res.statusCode, 403, `${id} ${action}`)
    }
  }
  assert.deepEqual(calls, [])
})

test('a login of another organization is not found', async () => {
  const { app, calls } = await setup({ linked: false, users: [user('other')] })
  const res = await post(app, '/api/admin/logins/other/blocked', { blocked: true })
  assert.equal(res.statusCode, 404)
  assert.deepEqual(calls, [])
})

test('without permission nothing happens', async () => {
  const { app, calls } = await setup({ allowed: false, users: [user('u1')] })
  assert.equal((await post(app, '/api/admin/logins/u1/blocked', { blocked: true })).statusCode, 403)
  assert.equal((await post(app, '/api/admin/registrations/u1/approve', {})).statusCode, 403)
  assert.deepEqual(calls, [])
})

test('blocking marks the login for this organization only, and is logged', async () => {
  const { app, calls, sqlLog } = await setup({ users: [user('u1')] })
  const res = await post(app, '/api/admin/logins/u1/blocked', { blocked: true })
  assert.equal(res.statusCode, 200)
  assert.deepEqual(calls, [], 'nothing is changed in Authentik')
  assert.ok(sqlLog.some(t => /insert into public\.login_blocks/.test(t)))
  assert.ok(sqlLog.some(t => /insert into public\.login_log/.test(t)))
  await post(app, '/api/admin/logins/u1/blocked', { blocked: false })
  assert.ok(sqlLog.some(t => /delete from public\.login_blocks/.test(t)))
})

test('rejecting a registration marks it, it stays in the pending group', async () => {
  const { app, calls, sqlLog } = await setup({ linked: false, users: [user('new1', { groups: [PENDING] })] })
  assert.equal((await post(app, '/api/admin/registrations/new1/reject', {})).statusCode, 200)
  assert.deepEqual(calls, [])
  assert.ok(sqlLog.some(t => /insert into public\.login_blocks/.test(t)))
})

test('approving takes the login out of the pending group, optionally linking a member', async () => {
  const { app, calls, sqlLog } = await setup({ linked: false, users: [user('new1', { groups: [PENDING] })] })
  const res = await post(app, '/api/admin/registrations/new1/approve', { person_id: '22222222-2222-4222-8222-222222222222' })
  assert.equal(res.statusCode, 200)
  assert.equal(calls[0][0], 'removeFromGroup')
  assert.equal(calls[0][1], PENDING)
  // a login that never signed in has no accounts row yet: it is created before the member is linked
  const account = sqlLog.findIndex(t => /insert into public\.accounts/.test(t))
  const link = sqlLog.findIndex(t => /update public\.persons set account_id/.test(t))
  assert.ok(account !== -1 && link > account, 'accounts row first, then the link')
  const again = await post(app, '/api/admin/registrations/new1/approve', {})
  assert.equal(again.statusCode, 200)
})

test('a failing database step leaves the registration pending', async () => {
  const { app, calls } = await setup({ linked: false, users: [user('new1', { groups: [PENDING] })], failOn: /update public\.persons set account_id/ })
  const res = await post(app, '/api/admin/registrations/new1/approve', { person_id: '22222222-2222-4222-8222-222222222222' })
  assert.equal(res.statusCode, 500)
  assert.deepEqual(calls, [], 'not removed from the pending group')
})

test('approving a login that is not pending is refused', async () => {
  const { app, calls } = await setup({ users: [user('u1')] })
  assert.equal((await post(app, '/api/admin/registrations/u1/approve', {})).statusCode, 409)
  assert.deepEqual(calls, [])
})

test('second factors are removed and sessions ended', async () => {
  const { app, calls } = await setup({ users: [user('u1')] })
  assert.equal((await post(app, '/api/admin/logins/u1/mfa/reset', {})).statusCode, 200)
  assert.equal((await post(app, '/api/admin/logins/u1/sessions/end', {})).statusCode, 200)
  assert.deepEqual(calls, [['deleteDevice', 'd1'], ['endSession', 's1'], ['endSession', 's2']])
})

test('role changes go to the activity log with who did it', async () => {
  const u = user('u1')
  const { app, calls, events } = await setup({ users: [u] })
  const res = await post(app, '/api/admin/roles', { account_id: 'u1', role: 'stafue', member: true })
  assert.equal(res.statusCode, 200)
  assert.deepEqual(calls, [['addToGroup', ROLE_GROUP, u.pk]])
  assert.equal(events.length, 1)
  const [org, actor, action, area, label, details] = events[0]
  assert.deepEqual([org, actor, action, area, label, details.role], [ORG, 'caller', 'role.add', 'role_members', u.name, 'Stammesführung'])
})

test('an invitation is created even when the mail server refuses (the link is handed over instead)', async () => {
  const sent = []
  const failing = { dryRun: false, sendOne: async m => {
    sent.push(m.to.address)
    throw new Error('Missing credentials for "PLAIN"')
  } }
  const { app } = await setup({ mailer: failing })
  const res = await app.inject({ method: 'POST', url: '/api/admin/persons/22222222-2222-4222-8222-222222222222/login', payload: { email: 'anna@example.org' } })
  assert.equal(res.statusCode, 200)
  const body = res.json()
  assert.deepEqual([body.status, body.emailed], ['invited', false])
  assert.match(body.link, /itoken=anna@example\.org/)
  assert.deepEqual(sent, ['anna@example.org'], 'it was tried')
})

test('the invitation carries the id of its row, which is what the first sign-in is linked by (#228)', async () => {
  const { app, calls, sqlLog } = await setup({ mailer: { dryRun: true } })
  await app.inject({ method: 'POST', url: '/api/admin/persons/22222222-2222-4222-8222-222222222222/login', payload: { email: 'anna@example.org' } })
  const ref = calls.find(c => c[0] === 'createInvitation')?.[1]
  assert.match(ref, /^[0-9a-f-]{36}$/)
  assert.ok(sqlLog.some(t => /insert into public\.login_invitations \(id,/.test(t)), 'the row is stored under that id')
})

test('approving also gives access to the app (the access group), before leaving the pending group', async () => {
  const { app, calls } = await setup({ linked: false, accessGroup: 'App Access', users: [user('new1', { groups: [PENDING] })] })
  assert.equal((await post(app, '/api/admin/registrations/new1/approve', {})).statusCode, 200)
  assert.deepEqual(calls.map(c => c.slice(0, 2)), [['addToGroup', ACCESS], ['removeFromGroup', PENDING]])
})

test('a login that already has access is not added again; a missing group is reported', async () => {
  const has = await setup({ linked: false, accessGroup: 'App Access', users: [user('new1', { groups: [PENDING, ACCESS] })] })
  assert.equal((await post(has.app, '/api/admin/registrations/new1/approve', {})).statusCode, 200)
  assert.deepEqual(has.calls.map(c => c[0]), ['removeFromGroup'])
  const missing = await setup({ linked: false, accessGroup: 'Nope', users: [user('new1', { groups: [PENDING] })] })
  assert.equal((await post(missing.app, '/api/admin/registrations/new1/approve', {})).statusCode, 500)
  assert.deepEqual(missing.calls, [], 'nothing changed in Authentik')
})

test('giving a role also gives access to the app; taking it away does not take access', async () => {
  const u = user('u1', { groups: [PENDING] })
  const { app, calls } = await setup({ accessGroup: 'App Access', users: [u] })
  assert.equal((await post(app, '/api/admin/roles', { account_id: 'u1', role: 'stafue', member: true })).statusCode, 200)
  assert.deepEqual(calls.map(c => c.slice(0, 2)), [['addToGroup', ACCESS], ['addToGroup', ROLE_GROUP]])
  assert.equal((await post(app, '/api/admin/roles', { account_id: 'u1', role: 'stafue', member: false })).statusCode, 200)
  assert.equal(calls.at(-1)[0], 'removeFromGroup')
  assert.equal(calls.filter(c => c[0] === 'addToGroup' && c[1] === ACCESS).length, 1)
})

test('a login can be linked to a household and unlinked; it gets access to the app', async () => {
  const existing = user('hh1', { groups: [PENDING] })
  const { app, calls, sqlLog, events } = await setup({ accessGroup: 'App Access', users: [existing] })
  const url = '/api/admin/households/33333333-3333-4333-8333-333333333333/logins'
  assert.equal((await app.inject({ method: 'POST', url, payload: { email: 'nobody@example.org' } })).statusCode, 404, 'no login with that e-mail')
  const res = await app.inject({ method: 'POST', url, payload: { email: existing.email } })
  assert.equal(res.statusCode, 200)
  assert.ok(sqlLog.some(t => /insert into public\.household_logins/.test(t)))
  assert.deepEqual(calls.map(c => c.slice(0, 2)), [['addToGroup', ACCESS]])
  assert.equal(events[0][2], 'login.link_household')
  const gone = await app.inject({ method: 'DELETE', url: `${url}/${existing.uuid}` })
  assert.equal(gone.statusCode, 404, 'the fake database returns no row: not linked')
})

test('blocking, signing out and resetting the second factor need org.admin, persons.write is not enough (#231)', async () => {
  const { app, calls } = await setup({ allowed: ['persons.write'], users: [user('u1')] })
  assert.equal((await post(app, '/api/admin/logins/u1/mfa/reset', {})).statusCode, 403)
  assert.equal((await post(app, '/api/admin/logins/u1/sessions/end', {})).statusCode, 403)
  assert.equal((await post(app, '/api/admin/logins/u1/blocked', { blocked: true })).statusCode, 403)
  assert.deepEqual(calls, [])
  const admin = await setup({ allowed: ['org.admin'], users: [user('u1')] })
  assert.equal((await post(admin.app, '/api/admin/logins/u1/mfa/reset', {})).statusCode, 200)
})

test('a login that a caller links must be one of this installation, never an administrator or a technical account (#231)', async () => {
  const link = (app, email) => app.inject({ method: 'POST', url: '/api/admin/persons/22222222-2222-4222-8222-222222222222/login', payload: { email } })
  const { app, calls } = await setup({ accessGroup: 'App Access', users: [
    user('su', { is_superuser: true, groups: [ACCESS] }), user('svc', { type: 'service_account', groups: [ACCESS] }),
    user('foreign', { groups: ['fermate'] }), user('ours', { groups: [ACCESS] })] })
  for (const email of ['su@example.org', 'svc@example.org', 'foreign@example.org']) {
    const res = await link(app, email)
    assert.equal(res.statusCode, 404, email)
    assert.match(res.json().message, /kein Login verknüpfen/)
  }
  assert.deepEqual(calls, [], 'nothing was written')
  const ok = await link(app, 'ours@example.org')
  assert.equal(ok.statusCode, 200)
  assert.deepEqual(ok.json(), { status: 'linked' }, 'the answer names nobody')
})

test('roles are only given to logins of this installation (#231)', async () => {
  const { app, calls } = await setup({ users: [user('su', { is_superuser: true })] })
  assert.equal((await post(app, '/api/admin/roles', { org: ORG, account_id: 'su', role: 'stafue', member: true })).statusCode, 403)
  assert.deepEqual(calls, [])
})

test('the list shows only the installation\'s own waiting group, not the one Authentik shares', async () => {
  const { app } = await setup({ pendingGroupName: 'SMS Beta Wartend', users: [
    user('mine', { groups: [PENDING] }), user('fermate', { groups: ['shared-group'] }),
  ] })
  const res = await app.inject({ method: 'GET', url: `/api/admin/registrations?org=${ORG}` })
  assert.deepEqual(res.json().map(r => r.account_id), ['mine'])
  const approve = await post(app, '/api/admin/registrations/fermate/approve', {})
  assert.equal(approve.statusCode, 409, 'a registration of another application cannot be approved here')
})
