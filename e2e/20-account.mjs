// "Mein Konto": the login's page, notification choices across devices, e-mail change with confirmation.
import { chromium } from 'playwright'
import { accessToken, accounts, check, dialog, finish, rest, restWrite, shot, signIn } from './lib.mjs'

const browser = await chromium.launch()
const { page, errors } = await signIn(browser, accounts.other)

console.log('1. The page')
{
  await page.getByRole('link', { name: 'Mein Konto' }).first().click()
  await page.waitForURL(/\/konto$/)
  await page.getByText('Benachrichtigungen', { exact: true }).waitFor()
  check((await page.locator('.v-main').innerText()).includes(accounts.other.email), 'shows the login and its e-mail address')
  check(await page.getByText('Passwort ändern', { exact: true }).count() === 1 && await page.locator('a[href*="/if/flow/"]').count() === 0, 'password change is inside the app (no link to Authentik, see spec 30)')
  check((await page.locator('.v-main').innerText()).includes('Olga'), 'lists the person the login acts for')
  await shot(page, 'account')
}

console.log('2. Notification choices')
{
  const prefs = () => rest(page, 'account_preferences?select=key,enabled')
  const row = title => page.locator(`.v-list-item:has-text("${title}")`)
  // per kind a push and a mail switch (#63)
  const kind = (key, channel) => page.locator(`tr[data-kind="${key}"] [data-channel="${channel}"]`)
  await kind('feed', 'push').locator('.v-selection-control').click()
  await page.waitForTimeout(800)
  check((await prefs()).some(p => p.key === 'push:feed' && p.enabled === false), 'switching the feed push off is stored for the login')
  await kind('feed', 'mail').locator('.v-selection-control').click()
  await page.waitForTimeout(800)
  check((await prefs()).some(p => p.key === 'mail:feed' && p.enabled === true), 'feed mails are off by default and can be switched on')
  await row('Mitteilungen aufs Handy').locator('.v-switch .v-selection-control').click()
  await page.waitForTimeout(800)
  check(await kind('feed', 'push').getAttribute('class').then(c => /v-input--disabled/.test(c)), 'with the master switch off the push switches are disabled')
  check(await kind('feed', 'mail').getAttribute('class').then(c => !/v-input--disabled/.test(c)), 'but not the mail switches')
  await row('Mitteilungen aufs Handy').locator('.v-switch .v-selection-control').click()
  await kind('feed', 'push').locator('.v-selection-control').click()
  await page.waitForTimeout(800)
  await kind('feed', 'mail').locator('.v-selection-control').click()
  await page.waitForTimeout(800)

  await row('Rundmails per E-Mail').locator('.v-switch .v-selection-control').click()
  await page.waitForTimeout(800)
  const [{ id: org }] = await rest(page, 'organizations?select=id')
  const optouts = await page.evaluate(async ([token, org]) => {
    const cfg = await (await fetch('/config.json')).json()
    const res = await fetch('/rest/v1/rpc/newsletter_enabled', { method: 'POST', headers: { 'apikey': cfg.supabase.anonKey, 'authorization': `Bearer ${token}`, 'content-type': 'application/json' }, body: JSON.stringify({ org }) })
    return res.json()
  }, [await accessToken(page), org])
  check(optouts === false, 'the newsletter choice is stored for the login\'s addresses')
  await row('Rundmails per E-Mail').locator('.v-switch .v-selection-control').click()
  await page.waitForTimeout(800)
  check((await prefs()).every(p => p.enabled || p.key === 'mail:feed'), 'everything is back as before')
}

console.log('3. Sign-out on all devices')
{
  check(await page.getByText('Name und E-Mail-Adresse ändern').count() === 1 && await page.getByText('Zweiter Faktor', { exact: true }).count() === 1, 'name, e-mail and second factor are entries of the page itself (#97)')
  await page.getByText('Auf allen Geräten abmelden').click()
  await dialog(page).getByRole('button', { name: 'Abmelden' }).click()
  await page.getByText('Du hast dich abgemeldet').waitFor({ timeout: 20_000 })
  check(true, 'signing out everywhere ends this session too')
  // #123: and it is in the organization's log
  const admin = await signIn(browser, accounts.admin)
  const [{ id: org }] = await rest(admin.page, 'organizations?select=id')
  const log = await restWrite(admin.page, 'POST', 'rpc/activity_entries', { org, actions: ['sessions_end'], lim: 10 })
  const mine = log.find(e => e.by_name === accounts.other.name)
  check(Boolean(mine) && Date.now() - new Date(mine.at).getTime() < 120_000 && mine.changes.sessions >= 1,
    'the Protokoll shows who signed out everywhere and how many sessions ended', JSON.stringify(log.map(e => [e.by_name, e.at, e.changes])))
  await admin.page.context().close()
}

check(errors.length === 0, 'no request errors', errors.join(' / '))
await browser.close()
finish()
