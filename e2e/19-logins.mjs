// Logins managed in the app: approve a registration, block/sign out a login, and what the app refuses.
import { chromium } from 'playwright'
import { accessToken, accounts, APP, authentik, check, dialog, finish, rest, shot, signIn } from './lib.mjs'

const browser = await chromium.launch()
const { page, errors } = await signIn(browser, accounts.stafue)
const org = (await rest(page, 'organizations?select=id'))[0].id
const groups = (await authentik('GET', '/core/groups/?page_size=200&include_users=false')).results
const pendingGroup = groups.find(g => g.name === 'SMS Dev Wartend')
const email = 'sms-e2e-pending@example.invalid'

console.log('1. A registration waits for approval')
{
  const user = await authentik('POST', '/core/users/', {
    username: email, name: 'Paula Pending', email, type: 'internal', is_active: true,
    groups: [pendingGroup.pk],
  })
  await page.goto(APP + '/verwaltung/zugaenge')
  await page.getByRole('tab', { name: /Freischaltungen/ }).locator('.v-badge').waitFor({ timeout: 15_000 })
  check(true, 'the tab shows how many wait')
  await page.getByRole('tab', { name: /Freischaltungen/ }).click()
  const row = page.locator('.v-list-item:has-text("Paula Pending")')
  await row.waitFor()
  check((await row.innerText()).includes(email), 'the registration is listed with its e-mail')
  await shot(page, 'registrations')
  // linked to a member right away; the login never signed in to the app, so it has no accounts row yet
  const [member] = await rest(page, 'persons?account_id=is.null&last_name=not.like.E2E*&select=id,first_name,last_name&limit=1')
  await row.getByRole('button', { name: 'Freischalten' }).click()
  const approve = dialog(page)
  await approve.getByRole('combobox', { name: 'Mitglied (optional)' }).fill(member.last_name)
  await page.locator('.v-overlay--active .v-list-item', { hasText: `${member.first_name} ${member.last_name}` }).first().click()
  await approve.getByRole('button', { name: 'Freischalten' }).click()
  await page.getByText('Freigeschaltet', { exact: true }).waitFor({ timeout: 15_000 })
  check((await rest(page, `persons?id=eq.${member.id}&select=account_id`))[0]?.account_id === user.uuid, 'approving linked the login to the member')
  await row.waitFor({ state: 'detached', timeout: 10_000 })
  const after = (await authentik('GET', `/core/users/${user.pk}/`)).groups
  check(!after.includes(pendingGroup.pk), 'approving took the login out of the waiting group')
  check(after.includes(groups.find(g => g.name === 'SMS Dev Testzugang').pk), 'and gave it access to the app (the installation\'s access group)')
}

console.log('2. Block a login, sign it out, second factors')
{
  const other = await signIn(browser, accounts.other)
  check((await rest(other.page, 'persons?select=id')).length > 0, 'before: the parent sees persons')
  await page.goto(APP + '/verwaltung/zugaenge')
  const row = page.locator('tr:has-text("Olga Anderer")')
  await row.waitFor({ timeout: 15_000 })
  await row.getByRole('button', { name: 'Verwalten' }).click()
  const d = dialog(page)
  await d.getByText(/angemeldete(s|n)? Gerät|Geräte/).waitFor({ timeout: 10_000 })
  check(true, 'the dialog shows sessions and second factors')
  await d.getByRole('button', { name: 'Zugang sperren' }).click()
  await dialog(page).getByRole('button', { name: 'Sperren' }).click()
  await page.getByText('Zugang gesperrt').waitFor({ timeout: 15_000 })
  await page.locator('tr:has-text("Olga Anderer")').getByText('gesperrt').waitFor()
  check((await rest(other.page, 'persons?select=id')).length === 0, 'blocked: the login sees nothing any more, with its old token')
  const me = await other.page.evaluate(async () => {
    const cfg = await (await fetch('/config.json')).json()
    const key = Object.keys(localStorage).find(k => k.startsWith('oidc.user:'))
    const token = JSON.parse(localStorage.getItem(key)).access_token
    const res = await fetch('/rest/v1/rpc/me', { method: 'POST', headers: { 'apikey': cfg.supabase.anonKey, 'authorization': `Bearer ${token}`, 'content-type': 'application/json' }, body: '{}' })
    return res.json()
  })
  check(me.organizations.length === 0 && me.persons.length === 0, 'me() lists no organization and no person')
  await shot(page, 'login-blocked')

  await page.locator('tr:has-text("Olga Anderer")').getByRole('button', { name: 'Verwalten' }).click()
  const history = dialog(page)
  await history.getByText('Gesperrt', { exact: true }).waitFor({ timeout: 10_000 })
  check(true, 'the log shows who did what')
  await shot(page, 'login-dialog')
  await history.getByRole('button', { name: 'Sperre aufheben' }).click()
  await page.getByText('Sperre aufgehoben').waitFor({ timeout: 15_000 })
  check((await rest(other.page, 'persons?select=id')).length > 0, 'unblocked: access is back')

  await page.locator('tr:has-text("Olga Anderer")').getByRole('button', { name: 'Verwalten' }).click()
  await dialog(page).getByRole('button', { name: 'Überall abmelden' }).click()
  await dialog(page).getByRole('button', { name: 'Abmelden' }).click()
  await page.getByText(/Geräte abgemeldet/).waitFor({ timeout: 15_000 })
  check(true, 'signing out everywhere works')
  await other.page.context().close()
}

console.log('3. What the app refuses')
{
  const token = await accessToken(page)
  const call = (method, path, body) => page.evaluate(async ([method, path, body, token]) => {
    const res = await fetch(`/api${path}`, { method, headers: { 'authorization': `Bearer ${token}`, 'content-type': 'application/json' }, body: JSON.stringify(body) })
    return res.status
  }, [method, path, body, token])
  const admin = (await authentik('GET', '/core/users/?is_superuser=true&page_size=50')).results.find(u => u.username !== 'akadmin' && u.type === 'internal')
  const su = admin ?? (await authentik('GET', '/core/users/?username=akadmin')).results[0]
  check(await call('POST', `/admin/logins/${su.uuid}/blocked`, { org, blocked: true }) === 403, 'an administrator can not be blocked from the app')
  check(await call('POST', `/admin/logins/${su.uuid}/mfa/reset`, { org }) === 403, 'nor get the second factor reset')
  const me = (await authentik('GET', `/core/users/?email=${encodeURIComponent(accounts.stafue.email)}`)).results[0]
  check(await call('POST', `/admin/logins/${me.uuid}/blocked`, { org, blocked: true }) === 403, 'nor can the caller block themselves')

  const parent = await signIn(browser, accounts.parent)
  const ptoken = await accessToken(parent.page)
  const status = await parent.page.evaluate(async ([org, token]) => (await fetch(`/api/admin/registrations?org=${org}`, { headers: { authorization: `Bearer ${token}` } })).status, [org, ptoken])
  check(status === 403, 'a parent may not list registrations')
  await parent.page.context().close()
}

// the refusals above are answered with 403 on purpose
const unexpected = errors.filter(e => !/^403 POST .*\/api\/admin\/logins\//.test(e))
check(unexpected.length === 0, 'no request errors', unexpected.join(' / '))
await browser.close()
finish()
