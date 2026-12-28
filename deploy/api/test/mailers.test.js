import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createMailers } from '../src/mailers.js'

// settings rows as the database would return them; asService runs the query function with a fake tagged template
function fakeDb (row) {
  return { asService: async fn => fn(() => (row ? [row] : [])) }
}
const secrets = { decrypt: () => 'geheim' }
const fallback = { host: 'smtp.example.org', port: 587, user: 'sms@example.org', password: 'pw', dryRun: false }

test('without settings the fallback from .env sends', async () => {
  const mailers = createMailers({ db: fakeDb(null), secrets, fallback })
  const mailer = await mailers.forOrg('org-1')
  assert.equal(mailer, mailers.fallback)
  assert.equal(mailer.dryRun, false)
})

test('settings without a server fall back to .env instead of silently not sending (#110)', async () => {
  const row = { organization_id: 'org-1', host: '', port: 587, security: 'starttls', username: '', password_enc: null, dry_run: true, reply_to: '', updated_at: 'a' }
  const mailers = createMailers({ db: fakeDb(row), secrets, fallback })
  assert.equal((await mailers.forOrg('org-1')).dryRun, false)
})

test('own settings with a server keep their test mode', async () => {
  const row = { organization_id: 'org-1', host: 'mail.example.org', port: 587, security: 'starttls', username: 'u', password_enc: 'x', dry_run: true, reply_to: '', updated_at: 'b' }
  const mailers = createMailers({ db: fakeDb(row), secrets, fallback })
  assert.equal((await mailers.forOrg('org-1')).dryRun, true)
})
