import assert from 'node:assert/strict'
import { test } from 'node:test'
import Fastify from 'fastify'
import { transportOptions } from '../src/mail.js'
import { amountCents } from '../src/routes/finance.js'
import mailSettings from '../src/routes/mailsettings.js'
import { createSecrets } from '../src/secrets.js'

test('stored secrets are encrypted and only readable with the same key', () => {
  const a = createSecrets('key-one')
  const stored = a.encrypt('smtp-geheim', 'smtp|org-a')
  assert.ok(stored.startsWith('v2:') && !stored.includes('smtp-geheim'))
  assert.notEqual(a.encrypt('smtp-geheim', 'smtp|org-a'), stored, 'a new nonce every time')
  assert.equal(a.decrypt(stored, 'smtp|org-a'), 'smtp-geheim')
  assert.equal(a.decrypt(stored, 'smtp|org-b'), null, 'bound to its place (#12): not for another organization')
  assert.equal(createSecrets('key-two').decrypt(stored, 'smtp|org-a'), null)
  assert.equal(createSecrets('').decrypt(stored, 'smtp|org-a'), null)
  assert.equal(a.decrypt(`${stored.slice(0, -4)}AAAA`, 'smtp|org-a'), null, 'tampering is detected')
  assert.equal(a.decrypt('v2:AAAA', 'smtp|org-a'), null, 'too short to hold a tag')
})

test('the security setting decides TLS', () => {
  assert.deepEqual(['tls', 'starttls', 'none'].map(security => {
    const o = transportOptions({ host: 'h', port: 1, security })
    return [o.secure, o.requireTLS, o.ignoreTLS]
  }), [[true, false, false], [false, true, false], [false, false, true]])
  assert.equal(transportOptions({ host: 'h', port: 465 }).secure, true, 'without a setting: port 465 is implicit TLS')
})

test('fees: the year\'s amount for the months, or the entry\'s own', () => {
  assert.equal(amountCents({ months: 12, amount: null }, '40.00'), 4000)
  assert.equal(amountCents({ months: 9, amount: null }, '40.00'), 3000)
  assert.equal(amountCents({ months: 0, amount: null }, '40.00'), 0)
  assert.equal(amountCents({ months: 3, amount: '15.50' }, '40.00'), 1550)
})

/** the routes with a fake database; `rows` is the stored mail_settings row */
async function setup ({ allowed = true } = {}) {
  let row = null
  const events = []
  const tx = (strings, ...values) => {
    const text = strings.join('?')
    if (/app\.can/.test(text)) {
      return Promise.resolve([{ ok: allowed }])
    }
    if (/insert into public\.mail_settings/.test(text)) {
      const [organization_id, host, port, security, username, password_enc, dry_run, reply_to] = values
      row = { organization_id, host, port, security, username, password_enc, dry_run, reply_to, updated_at: new Date() }
    }
    return Promise.resolve([])
  }
  const db = { asUser: (claims, fn) => fn(tx), asService: fn => fn(tx), logEvent: async (...a) => events.push(a) }
  const secrets = createSecrets('test-key')
  const mailers = { settingsOf: async () => row, fromSettings: () => ({ verify: async () => true }) }
  const app = Fastify()
  app.addHook('onRequest', async req => {
    req.claims = { sub: 'admin' }
  })
  await app.register(mailSettings, { db, mailers, secrets, fallback: { host: '', dryRun: true } })
  return { app, events, stored: () => row, secrets }
}

test('the password is stored encrypted, never returned, and never logged', async () => {
  const { app, events, stored, secrets } = await setup()
  const save = body => app.inject({ method: 'PUT', url: '/api/admin/mail-settings', payload: { org: '11111111-1111-4111-8111-111111111111', host: 'smtp.example.org', port: 587, ...body } })
  const res = await save({ username: 'u', password: 'geheim', dry_run: false })
  assert.equal(res.statusCode, 200)
  assert.equal(res.json().has_password, true)
  assert.ok(!res.body.includes('geheim') && !res.body.includes(stored().password_enc))
  assert.equal(secrets.decrypt(stored().password_enc, 'smtp|11111111-1111-4111-8111-111111111111'), 'geheim')
  assert.ok(!JSON.stringify(events).includes('geheim'))
  assert.equal(events[0][2], 'update')
  assert.equal(events[0][5].password.new, 'neu gesetzt')

  const enc = stored().password_enc
  await save({ username: 'u', dry_run: false })
  assert.equal(stored().password_enc, enc, 'without a password field the stored one stays')
  await save({ password: '' })
  assert.equal(stored().password_enc, null, 'an empty password removes it')
  assert.equal(stored().dry_run, true, 'test mode is the default')
  assert.equal((await save({ host: 'bad host!' })).statusCode, 400)
})

test('only org.admin reads or changes the mail server', async () => {
  const { app, stored } = await setup({ allowed: false })
  assert.equal((await app.inject({ method: 'GET', url: '/api/admin/mail-settings?org=11111111-1111-4111-8111-111111111111' })).statusCode, 403)
  assert.equal((await app.inject({ method: 'PUT', url: '/api/admin/mail-settings', payload: { org: '11111111-1111-4111-8111-111111111111', host: 'x' } })).statusCode, 403)
  assert.equal(stored(), null)
})
