// UI review: every page and dialog, desktop and phone, as viewport screenshots in out/review.
// Run: e2e/run.sh review [d|m]
import fs from 'node:fs'
import { chromium } from 'playwright'
import { accounts, APP, AUTH, nextCode } from './lib.mjs'

fs.mkdirSync('/w/review', { recursive: true })
const only = process.argv[2] // optional: d or m
const scheme = process.env.SCHEME === 'dark' ? 'dark' : 'light' // SCHEME=dark: the device prefers dark mode

const browser = await chromium.launch()
for (const [tag, viewport] of [['d', { width: 1400, height: 900 }], ['m', { width: 390, height: 844 }]]) {
  if (only && only !== tag) {
    continue
  }
  const context = await browser.newContext({ viewport, locale: 'de-DE', timezoneId: 'Europe/Berlin', colorScheme: scheme })
  const page = await context.newPage()
  const problems = []
  page.on('pageerror', e => problems.push(String(e).slice(0, 160)))
  await page.goto(APP + '/')
  await page.waitForURL(u => u.hostname === new URL(AUTH).hostname, { timeout: 20_000 })
  await page.locator('input[name=uidField]').fill(accounts.stafue.email)
  await page.locator('button[type=submit]').first().click()
  await page.locator('input[name=uidField]').waitFor({ state: 'detached', timeout: 20_000 })
  await page.locator('input[name=password]').fill(accounts.stafue.password)
  await page.locator('button[type=submit]').first().click()
  await page.locator('input[name=code]').fill(nextCode(accounts.stafue))
  await page.locator('button[type=submit]').first().click()
  await page.getByText('Willkommen beim').waitFor({ timeout: 30_000 })

  const snap = async name => {
    await page.waitForTimeout(700)
    await page.screenshot({ path: `/w/review/${scheme === 'dark' ? 'dark-' : ''}${tag}-${name}.png` })
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1)
    if (overflow) {
      problems.push(`${name}: horizontal overflow`)
    }
  }
  // opens a dialog, screenshots top and (if scrollable) bottom, closes it
  const dlg = async (name, open) => {
    await open()
    const card = page.locator('.v-overlay--active .v-card').last()
    await card.waitFor({ timeout: 10_000 })
    await snap(`${name}`)
    const scroller = card.locator('.v-card-text').first()
    const scrollable = await scroller.evaluate(el => el.scrollHeight > el.clientHeight + 4).catch(() => false)
    if (scrollable) {
      await scroller.evaluate(el => el.scrollTo(0, el.scrollHeight))
      await snap(`${name}-end`)
    }
    await page.keyboard.press('Escape')
    await page.waitForTimeout(400)
  }
  const go = async (path, wait) => {
    await page.goto(APP + path)
    if (wait) {
      await page.locator(wait).first().waitFor({ timeout: 15_000 })
    }
  }

  await snap('home')
  if (tag === 'm') {
    await page.locator('.v-app-bar-nav-icon').click()
    await snap('nav-open')
    await page.keyboard.press('Escape')
  }
  await go('/mitglieder', 'tbody tr')
  await snap('members')
  await dlg('person-new', () => page.getByRole('button', { name: 'Anlegen' }).click())
  const kid = await page.evaluate(async () => {
    const cfg = await (await fetch('/config.json')).json()
    const key = Object.keys(localStorage).find(k => k.startsWith('oidc.user:'))
    const token = JSON.parse(localStorage.getItem(key)).access_token
    return (await (await fetch('/rest/v1/persons?external_ref=eq.person-h1-c1&select=id', { headers: { apikey: cfg.supabase.anonKey, authorization: `Bearer ${token}` } })).json())[0].id
  })
  await go(`/mitglieder/${kid}`, 'text=Notfallkontakte')
  await snap('member')
  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight))
  await snap('member-bottom')
  await page.evaluate(() => window.scrollTo(0, 0))
  for (const [name, title] of [['edit-general', 'Allgemein'], ['edit-health', 'Gesundheit'], ['edit-bank', 'Bankverbindung']]) {
    // sections the reviewing role can't see (bank data: finance only) are skipped
    const button = page.locator(`.v-card:has(.v-card-title:text-is("${title}")) button`).first()
    if (await button.count() > 0) {
      await dlg(name, () => button.click())
    }
  }
  await dlg('edit-household', () => page.locator('.v-card:has(.v-card-title:text-is("Familie Hermighausen")) button').first().click())
  await dlg('emergency-add', () => page.locator('.v-card:has(.v-card-title:text-is("Notfallkontakte")) button:has(.mdi-plus)').click())
  await dlg('avatar', () => page.locator('.v-badge.clickable').click())

  await go('/gruppen', '.v-treeview')
  await snap('groups')
  await dlg('group-new', () => page.getByRole('button', { name: 'Anlegen' }).click())
  await dlg('group-add-person', () => page.getByRole('button', { name: 'Hinzufügen' }).click())

  await go('/kalender', '.v-main .v-list-item')
  await snap('calendar')
  await page.locator('[data-test=view-menu]').click()
  await page.locator('[data-test=view-month]').click()
  await snap('calendar-month')
  await page.locator('[data-test=view-menu]').click()
  await page.locator('[data-test=view-list]').click()
  await dlg('event-new', () => page.getByRole('button', { name: 'Neuer Termin' }).click())
  await page.locator('.v-main .v-list-item').first().click()
  await page.waitForURL(/\/termine\//)
  await snap('event')

  await go('/fundsachen', '.v-card-title')
  await snap('fundsachen')
  await dlg('fundsache-new', () => page.getByRole('button', { name: 'Eintragen' }).click())

  await go('/mails', '.v-tab')
  await snap('mails')
  await go('/mails/neu', 'text=Empfänger')
  await snap('mail-new')

  await go('/fotos')
  await snap('galleries')
  await go('/verwaltung/zugaenge', '.v-list-item')
  await snap('admin-logins')
  await go('/einstellungen', 'text=Darstellung')
  await snap('settings')

  console.log(tag, problems.length > 0 ? problems.join('\n') : 'no problems')
  await context.close()
}
await browser.close()
