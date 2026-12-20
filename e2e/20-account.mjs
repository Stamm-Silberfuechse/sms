// "Mein Konto": the login's page, notification choices across devices, e-mail change with confirmation.
import { chromium } from 'playwright'
import { accessToken, accounts, check, dialog, finish, rest, shot, signIn } from './lib.mjs'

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
  await row('Live-Feed von Fahrten').locator('.v-switch .v-selection-control').click()
  await page.waitForTimeout(800)
  check((await prefs()).some(p => p.key === 'feed' && p.enabled === false), 'switching the feed off is stored for the login')
  await row('Mitteilungen aufs Handy').locator('.v-switch .v-selection-control').click()
  await page.waitForTimeout(800)
  check(await row('Live-Feed von Fahrten').getAttribute('class').then(c => /v-list-item--disabled/.test(c)), 'with the master switch off the others are disabled')
  await row('Mitteilungen aufs Handy').locator('.v-switch .v-selection-control').click()
  await row('Live-Feed von Fahrten').locator('.v-switch .v-selection-control').click()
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
  check((await prefs()).every(p => p.enabled), 'everything is back on')
}

console.log('3. Sign-out on all devices')
{
  check(await page.getByText('Name und E-Mail-Adresse ändern').count() === 1 && await page.getByText('Zweiter Faktor', { exact: true }).count() === 1, 'name, e-mail and second factor are entries of the page itself (#97)')
  await page.getByText('Auf allen Geräten abmelden').click()
  await dialog(page).getByRole('button', { name: 'Abmelden' }).click()
  await page.getByText('Du hast dich abgemeldet').waitFor({ timeout: 20_000 })
  check(true, 'signing out everywhere ends this session too')
}

check(errors.length === 0, 'no request errors', errors.join(' / '))
await browser.close()
finish()
