import assert from 'node:assert/strict'
import { test } from 'node:test'
import Fastify from 'fastify'
import { createFlows, FlowError } from '../src/flows.js'
import flowRoutes from '../src/routes/flows.js'

/** a stand-in for Authentik's flow executor: login (e-mail, password), a settings flow, devices */
function fakeAuthentik ({ mePk = 7 } = {}) {
  const calls = []
  const state = { loggedIn: false }
  const json = (body, init = {}) => ({
    ok: (init.status ?? 200) < 400, status: init.status ?? 200,
    headers: { getSetCookie: () => init.cookies ?? [], get: name => (name === 'location' ? init.location : null) },
    text: async () => (body === null ? '' : JSON.stringify(body)),
  })
  const fetchImpl = async (url, init) => {
    const path = new URL(url).pathname + new URL(url).search
    calls.push({ path, method: init.method, headers: init.headers, body: init.body ? JSON.parse(init.body) : undefined })
    if (path.startsWith('/api/v3/flows/executor/default-authentication-flow/')) {
      if (init.method === 'GET' && state.identified && !state.loggedIn) {
        return json({ component: 'ak-stage-password', flow_info: { title: 'Anmelden' }, pending_user_avatar: 'data:x' })
      }
      if (init.method === 'GET') {
        return json({ component: 'ak-stage-identification', flow_info: { title: 'Anmelden', background: '/x.jpg' } }, { cookies: ['authentik_csrf=tok1; Path=/', 'authentik_session=sess1; Path=/; HttpOnly'] })
      }
      const body = JSON.parse(init.body)
      if (body.component === 'ak-stage-identification') {
        state.identified = true
        return json(null, { status: 302, location: '/api/v3/flows/executor/default-authentication-flow/?query=' })
      }
      if (body.password === 'secret') {
        state.loggedIn = true
        return json({ component: 'xak-flow-redirect', to: '/' })
      }
      return json({ component: 'ak-stage-password', flow_info: {}, response_errors: { password: [{ string: 'Ungültiges Passwort' }] } })
    }
    if (path.startsWith('/api/v3/core/users/me/')) {
      return json({ user: { pk: mePk } })
    }
    if (path.startsWith('/api/v3/flows/executor/default-user-settings-flow/')) {
      return init.method === 'GET'
        ? json({ component: 'ak-stage-prompt', flow_info: { title: 'Deine Daten' }, fields: [] })
        : json({ component: 'xak-flow-redirect', to: '/' })
    }
    if (path.startsWith('/api/v3/authenticators/all/')) {
      return json([{ meta_model_name: 'authentik_stages_authenticator_totp.totpdevice', pk: '3', name: 'Handy', created: 'c', last_used: null }])
    }
    if (path.startsWith('/api/v3/authenticators/totp/3/')) {
      return json(null, { status: 204 })
    }
    if (path.startsWith('/api/v3/flows/executor/enrollment-approval/')) {
      return json({ component: 'ak-stage-prompt', flow_info: { title: 'Konto erstellen' }, fields: [] })
    }
    if (path.startsWith('/api/v3/flows/executor/sms-invitation/')) {
      return json({ component: 'ak-stage-prompt', flow_info: { title: 'Einladung' }, fields: [] })
    }
    return json({}, { status: 404 })
  }
  return { fetchImpl, calls, state }
}

const open = (flows, over = {}) => flows.openAccount({ sub: 'me', email: 'me@x.org', pk: 7, ...over })

test('an account session logs in with the login\'s e-mail and asks for the password only', async () => {
  const fake = fakeAuthentik()
  const flows = createFlows({ url: 'https://auth.test', fetchImpl: fake.fetchImpl })
  const first = await open(flows)
  assert.equal(first.challenge.component, 'ak-stage-password')
  assert.equal(first.challenge.title, 'Anmelden')
  assert.equal(first.challenge.pending_user_avatar, undefined)
  assert.equal(first.unlocked, false)
  const ident = fake.calls.find(c => c.body?.component === 'ak-stage-identification')
  assert.equal(ident.body.uid_field, 'me@x.org')
  // the cookies Authentik set come back with the CSRF header, a Referer and an Origin
  const last = fake.calls.at(-1)
  assert.match(last.headers.cookie, /authentik_session=sess1/)
  assert.equal(last.headers['x-authentik-csrf'], 'tok1')
  assert.equal(last.headers.referer, 'https://auth.test/')
})

test('a wrong password stays on the password step; the right one unlocks', async () => {
  const flows = createFlows({ url: 'https://auth.test', fetchImpl: fakeAuthentik().fetchImpl })
  const { id } = await open(flows)
  const wrong = await flows.step(id, { component: 'ak-stage-password', password: 'nope' }, { sub: 'me' })
  assert.equal(wrong.unlocked, false)
  assert.equal(wrong.challenge.response_errors.password[0].string, 'Ungültiges Passwort')
  const ok = await flows.step(id, { component: 'ak-stage-password', password: 'secret' }, { sub: 'me' })
  assert.equal(ok.unlocked, true)
  assert.equal(ok.challenge.component, 'done')
})

test('own flows and devices need the unlock; another login cannot use the session', async () => {
  const flows = createFlows({ url: 'https://auth.test', fetchImpl: fakeAuthentik().fetchImpl })
  const { id } = await open(flows)
  await assert.rejects(flows.startAccountFlow(id, 'profile', { sub: 'me' }), { status: 403 })
  await assert.rejects(flows.devices(id, { sub: 'me' }), { status: 403 })
  await flows.step(id, { component: 'ak-stage-password', password: 'secret' }, { sub: 'me' })
  await assert.rejects(flows.devices(id, { sub: 'someone-else' }), { status: 404 })
  await assert.rejects(flows.step(id, { component: 'x' }, { sub: null }), { status: 404 })
  const profile = await flows.startAccountFlow(id, 'profile', { sub: 'me' })
  assert.equal(profile.challenge.title, 'Deine Daten')
  assert.equal((await flows.step(id, { component: 'ak-stage-prompt', name: 'Neu' }, { sub: 'me' })).challenge.component, 'done')
  await assert.rejects(flows.startAccountFlow(id, 'unknown', { sub: 'me' }), { status: 400 })
  assert.deepEqual(await flows.devices(id, { sub: 'me' }), [{ kind: 'totp', pk: '3', name: 'Handy', created: 'c', last_used: null }])
  await flows.deleteDevice(id, 'totp', '3', { sub: 'me' })
  await assert.rejects(flows.deleteDevice(id, 'totp', '../x', { sub: 'me' }), { status: 400 })
})

test('a login that belongs to another Authentik account is refused', async () => {
  const flows = createFlows({ url: 'https://auth.test', fetchImpl: fakeAuthentik({ mePk: 99 }).fetchImpl })
  const { id } = await open(flows)
  await assert.rejects(flows.step(id, { component: 'ak-stage-password', password: 'secret' }, { sub: 'me' }), { status: 403 })
  await assert.rejects(flows.devices(id, { sub: 'me' }), { status: 404 })
})

test('opening the security page is limited per login, not per address', async () => {
  const flows = createFlows({ url: 'https://auth.test', fetchImpl: fakeAuthentik().fetchImpl })
  for (let i = 0; i < 10; i++) {
    await open(flows)
  }
  await assert.rejects(open(flows), { status: 429 })
  await open(flows, { sub: 'someone-else' })
})

test('sessions expire when idle', async () => {
  let t = 1_000_000
  const flows = createFlows({ url: 'https://auth.test', fetchImpl: fakeAuthentik().fetchImpl, now: () => t })
  const { id } = await open(flows)
  t += 16 * 60 * 1000
  await assert.rejects(flows.step(id, { component: 'ak-stage-password', password: 'secret' }, { sub: 'me' }), { status: 404 })
})

test('public flows: only the known ones, invitations need a plausible token, starts are throttled', async () => {
  const fake = fakeAuthentik()
  const flows = createFlows({ url: 'https://auth.test', invitationFlow: 'sms-invitation', fetchImpl: fake.fetchImpl })
  assert.equal((await flows.openPublic({ flow: 'registration', ip: '2.2.2.2' })).challenge.title, 'Konto erstellen')
  const invitation = await flows.openPublic({ flow: 'invitation', token: 'abcd-1234-efgh', ip: '2.2.2.2' })
  assert.equal(invitation.challenge.title, 'Einladung')
  assert.match(fake.calls.at(-1).path, /query=itoken%3Dabcd-1234-efgh/)
  await assert.rejects(flows.openPublic({ flow: 'invitation', token: '../x', ip: '2.2.2.2' }), FlowError)
  await assert.rejects(flows.openPublic({ flow: 'login', ip: '2.2.2.2' }), { status: 400 })
  for (let i = 0; i < 20; i++) {
    await flows.openPublic({ flow: 'registration', ip: '3.3.3.3' }).catch(() => {})
  }
  await assert.rejects(flows.openPublic({ flow: 'registration', ip: '3.3.3.3' }), { status: 429 })
  // a public session id is not usable as an account session
  const { id } = await flows.openPublic({ flow: 'registration', ip: '4.4.4.4' })
  await assert.rejects(flows.step(id, { component: 'x' }, { sub: 'me' }), { status: 404 })
})

test('the routes answer with the German message of a flow error', async () => {
  const flows = createFlows({ url: 'https://auth.test', fetchImpl: fakeAuthentik().fetchImpl })
  const app = Fastify()
  app.addHook('onRequest', async req => {
    req.claims = { sub: 'me' }
  })
  app.setErrorHandler((error, req, reply) => reply.code(error.status ?? 500).send({ error: error.message }))
  await app.register(flowRoutes, { authentik: { configured: true, userByUuid: async () => ({ pk: 7, email: 'me@x.org' }) }, flows })
  const started = await app.inject({ method: 'POST', url: '/api/account/security' })
  assert.equal(started.json().challenge.component, 'ak-stage-password')
  const early = await app.inject({ method: 'POST', url: `/api/account/security/${started.json().id}/flow`, payload: { flow: 'password' } })
  assert.equal(early.statusCode, 403)
  assert.match(early.json().error, /Passwort/)
})

test('wrong passwords end the session after a few tries (#238)', async () => {
  const flows = createFlows({ url: 'https://auth.test', fetchImpl: fakeAuthentik().fetchImpl })
  const { id } = await open(flows)
  const wrong = () => flows.step(id, { component: 'ak-stage-password', password: 'nope' }, { sub: 'me', ip: '203.0.113.5' })
  for (let i = 0; i < 4; i++) {
    assert.ok((await wrong()).challenge.response_errors)
  }
  await assert.rejects(wrong(), { status: 429 })
  // the session is gone, even the right password no longer works in it
  await assert.rejects(flows.step(id, { component: 'ak-stage-password', password: 'secret' }, { sub: 'me', ip: '203.0.113.5' }), { status: 404 })
})

test('failures count per login across sessions and block new ones for a while (#238)', async () => {
  let t = 1_000_000
  const flows = createFlows({ url: 'https://auth.test', fetchImpl: fakeAuthentik().fetchImpl, now: () => t })
  for (let round = 0; round < 2; round++) {
    const { id } = await open(flows, { ip: `198.51.100.${round}` })
    for (let i = 0; i < 4; i++) {
      await flows.step(id, { component: 'ak-stage-password', password: 'nope' }, { sub: 'me', ip: `198.51.100.${round}` })
    }
  }
  // 8 failures: the login is locked, from any address
  await assert.rejects(open(flows, { ip: '192.0.2.1' }), { status: 429 })
  await open(flows, { sub: 'someone-else', ip: '192.0.2.1' })
  t += 16 * 60 * 1000
  await open(flows, { ip: '192.0.2.1' })
})

test('failures of one client address block its public flows (#238)', async () => {
  const flows = createFlows({ url: 'https://auth.test', fetchImpl: fakeAuthentik().fetchImpl })
  for (let i = 0; i < 6; i++) {
    const { id } = await open(flows, { sub: `user-${i}`, ip: '203.0.113.9' })
    for (let j = 0; j < 4; j++) {
      await flows.step(id, { component: 'ak-stage-password', password: 'nope' }, { sub: `user-${i}`, ip: '203.0.113.9' })
    }
  }
  // 24 so far: one more reaches the limit of 25
  const { id } = await open(flows, { sub: 'user-last', ip: '203.0.113.9' })
  await flows.step(id, { component: 'ak-stage-password', password: 'nope' }, { sub: 'user-last', ip: '203.0.113.9' })
  await assert.rejects(flows.openPublic({ flow: 'registration', ip: '203.0.113.9' }), { status: 429 })
  await flows.openPublic({ flow: 'registration', ip: '203.0.113.10' })
})

test('the person\'s address goes to Authentik as X-Forwarded-For, and only when it is an address', async () => {
  const fake = fakeAuthentik()
  const flows = createFlows({ url: 'https://auth.test', fetchImpl: fake.fetchImpl })
  await open(flows, { ip: '203.0.113.7' })
  assert.ok(fake.calls.length > 0 && fake.calls.every(c => c.headers['x-forwarded-for'] === '203.0.113.7'))
  const other = fakeAuthentik()
  await open(createFlows({ url: 'https://auth.test', fetchImpl: other.fetchImpl }), { ip: 'evil, 10.0.0.1' })
  assert.ok(other.calls.every(c => c.headers['x-forwarded-for'] === undefined))
})
