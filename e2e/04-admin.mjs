// Admin: invite a parent through Authentik, first sign-in links the login, roles as Authentik groups.
import { chromium } from 'playwright'
import { accounts, APP, AUTH, authentik, check, finish, shot, signIn } from './lib.mjs'

async function personId (page, ref) {
  return page.evaluate(async ref => {
    const cfg = await (await fetch('/config.json')).json()
    const key = Object.keys(localStorage).find(k => k.startsWith('oidc.user:'))
    const token = JSON.parse(localStorage.getItem(key)).access_token
    const res = await fetch(`/rest/v1/persons?external_ref=eq.${ref}&select=id`, { headers: { apikey: cfg.supabase.anonKey, authorization: `Bearer ${token}` } })
    return (await res.json())[0].id
  }, ref)
}

const browser = await chromium.launch()
console.log('1. Admin invites a parent')
const { page, errors } = await signIn(browser, accounts.stafue)
const nav = await page.locator('.v-navigation-drawer .v-list-item-title').allInnerTexts()
check(nav.includes('Verwaltung') && !nav.includes('Zugänge & Rollen'), 'one navigation entry "Verwaltung"')
await page.goto(`${APP}/verwaltung`)
await page.getByText('Zugänge & Rollen').waitFor({ timeout: 10_000 })
check(await page.locator('.v-card-title').allInnerTexts().then(t => ['Zugänge & Rollen', 'Organisation', 'Dateien'].every(x => t.includes(x))), 'the admin page lists its pages')
const dolores = await personId(page, 'person-h2-g1')
await page.goto(`${APP}/mitglieder/${dolores}`)
const card = page.locator('.v-card:has(.v-card-title:text-is("Login"))')
await card.getByLabel('E-Mail-Adresse').waitFor({ timeout: 15_000 })
await card.getByLabel('E-Mail-Adresse').fill(accounts.invited.email)
await shot(page, 'login-card-empty')
await card.getByRole('button', { name: 'Verknüpfen oder einladen' }).click()
const dlg = page.locator('.v-overlay--active .v-card').last()
await dlg.getByText('Einladung erstellt').waitFor({ timeout: 20_000 })
const link = await dlg.getByRole('textbox', { name: 'Einladungslink' }).inputValue()
check(/\/einladung\/[0-9a-f-]{36}$/.test(link), 'invitation link created (no SMTP: shown to copy)', link.replace(/einladung\/.*/, 'einladung/…'))
await dlg.getByRole('button', { name: 'Schließen' }).click()
await card.getByText('Eingeladen:').waitFor()
check(true, 'login card shows the open invitation')
await shot(page, 'login-card-invited')

console.log('2. The parent accepts the invitation')
{
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: 'de-DE' })
  const p = await ctx.newPage()
  await p.goto(link)
  await p.getByLabel('Passwort', { exact: true }).waitFor({ timeout: 20_000 })
  const shown = await p.getByLabel('E-Mail').inputValue().catch(() => '')
  check(shown === accounts.invited.email, 'the flow shows the invited email (read only), inside the app', shown)
  await p.screenshot({ path: '/w/shots/invitation-flow.png', fullPage: true })
  await p.getByLabel('Passwort', { exact: true }).fill(accounts.invited.password)
  await p.getByLabel(/wiederholen/).fill(accounts.invited.password)
  await p.getByRole('button', { name: 'Konto anlegen' }).click()
  await p.getByText('Dein Konto ist angelegt').waitFor({ timeout: 30_000 })
  check(true, 'password set, account created (no jump to Authentik)')
  const [user] = (await authentik('GET', `/core/users/?email=${encodeURIComponent(accounts.invited.email)}`)).results
  check(user && user.type === 'internal' && user.groups.length === 0, 'Authentik user created by the flow: internal, in no group', JSON.stringify(user?.groups))
  // dev only: the SMS app is limited to "authentik Admins" and "SMS Dev Testzugang" while in development
  const groups = (await authentik('GET', '/core/groups/?page_size=200&include_users=false')).results
  await authentik('POST', `/core/groups/${groups.find(g => g.name === 'SMS Dev Testzugang').pk}/add_user/`, { pk: user.pk })
  await p.getByRole('button', { name: 'Anmelden' }).click()
  await p.waitForURL(u => u.hostname === new URL(AUTH).hostname, { timeout: 20_000 })
  await p.locator('input[name=uidField]').fill(accounts.invited.email)
  await p.locator('button[type=submit]').first().click()
  await p.locator('input[name=uidField]').waitFor({ state: 'detached', timeout: 20_000 })
  await p.locator('input[name=password]').fill(accounts.invited.password)
  await p.locator('button[type=submit]').first().click()
  await p.getByText('Meine Familie').waitFor({ timeout: 30_000 })
  const family = await p.locator('.v-card:has-text("Meine Familie") .v-list-item-title').allInnerTexts()
  check(family[0]?.includes('Dolores') && family.length > 1, 'first sign-in links the login: she sees her family', family.join(' | '))
  await p.screenshot({ path: '/w/shots/invited-home-mobile.png', fullPage: true })
  await ctx.close()
}

console.log('3. Admin sees the login and gives a role')
await page.reload()
await card.getByText(accounts.invited.email).waitFor({ timeout: 15_000 })
check(true, 'member page shows the linked login')
await page.goto(`${APP}/verwaltung/zugaenge`)
const row = page.locator('tr:has-text("' + accounts.invited.email + '")')
await row.waitFor({ timeout: 20_000 })
check(await row.locator('.v-chip:has-text("Dolores")').count() === 1, 'the login is listed with its person')
const self = page.locator(`tr:has-text("${accounts.stafue.email}")`)
check(await self.locator('.v-chip:has-text("Stammesführung")').count() === 1, 'role holders are listed with their roles (from Authentik)')
await row.getByRole('button', { name: 'Rollen' }).click()
await page.locator('.v-overlay--active .v-list-item:has-text("Kassenwart")').click()
await page.getByText(/ist jetzt Kassenwart/).waitFor({ timeout: 15_000 })
let groups = (await authentik('GET', '/core/groups/?page_size=200&include_users=true')).results
const kw = groups.find(g => g.name === 'SMS Silberfüchse: Kassenwart')
check(kw.users_obj.some(u => u.email === accounts.invited.email), 'Authentik group membership set')
await shot(page, 'admin-logins')
await page.locator('.v-overlay--active .v-list-item:has-text("Kassenwart")').click()
await page.getByText('Kassenwart entzogen').waitFor({ timeout: 15_000 })
groups = (await authentik('GET', '/core/groups/?page_size=200&include_users=true')).results
check(!groups.find(g => g.name === 'SMS Silberfüchse: Kassenwart').users_obj.some(u => u.email === accounts.invited.email), 'and removed again')
await page.keyboard.press('Escape')
await page.setViewportSize({ width: 390, height: 844 })
await page.reload()
await row.waitFor({ timeout: 20_000 })
await page.waitForTimeout(500)
check(!(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1)), 'admin page fits a phone')
await shot(page, 'admin-logins-mobile')
check(errors.length === 0, 'no request errors', errors.join(' / '))

await browser.close()
finish()
