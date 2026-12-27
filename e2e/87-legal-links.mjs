// Impressum und Datenschutz überall verlinkt (#89): with addresses set under Verwaltung → Datenschutz, the sign-in page, Registrieren,
// Passwort vergessen (without a login, from /api/public/info), the page of a login without an organization and the settings show both
// links; on a phone nothing overflows. The organization's settings are restored at the end.
import { chromium } from 'playwright'
import { accounts, APP, check, finish, rest, restWrite, shot, signIn } from './lib.mjs'

const PRIVACY = 'https://e2e.invalid/datenschutz.html'
const IMPRINT = 'https://e2e.invalid/impressum.html'

const browser = await chromium.launch()
const { page: admin } = await signIn(browser, accounts.admin)
const [org] = await rest(admin, 'organizations?select=id,settings&slug=eq.silberfuechse')
const settingsBefore = org.settings ?? {}
await restWrite(admin, 'PATCH', `organizations?id=eq.${org.id}`,
  { settings: { ...settingsBefore, privacy: { ...settingsBefore.privacy, policy_url: PRIVACY, imprint_url: IMPRINT } } })

async function links (page, where) {
  const nav = page.locator('nav[aria-label="Rechtliches"]').last()
  await nav.waitFor({ timeout: 15_000 })
  const hrefs = await nav.locator('a').evaluateAll(as => as.map(a => a.getAttribute('href')))
  check(hrefs.includes(PRIVACY) && hrefs.includes(IMPRINT), `${where}: Links zu Datenschutz und Impressum`, JSON.stringify(hrefs))
}

try {
  console.log('1. without a login')
  for (const [w, h, device] of [[1280, 800, 'Desktop'], [360, 740, 'Handy']]) {
    const ctx = await browser.newContext({ viewport: { width: w, height: h } })
    const page = await ctx.newPage()
    for (const [path, name] of [['/anmelden', 'Anmeldung'], ['/registrieren', 'Registrieren'], ['/passwort-vergessen', 'Passwort vergessen']]) {
      await page.goto(APP + path)
      await links(page, `${name} (${device})`)
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)
      check(!overflow, `${name} (${device}): nichts ragt über den Rand`)
    }
    if (device === 'Handy') {
      await page.goto(APP + '/anmelden')
      await page.locator('nav[aria-label="Rechtliches"]').waitFor()
      await shot(page, '87-anmelden-handy')
    }
    await ctx.close()
  }

  console.log('2. a login without an organization')
  {
    const { page } = await signIn(browser, accounts.nobody, undefined, 'noch keinem Mitglied zugeordnet')
    await links(page, 'Kein Zugang')
    await page.context().close()
  }

  console.log('3. settings of a member')
  {
    const { page } = await signIn(browser, accounts.stafue)
    await page.goto(APP + '/einstellungen')
    const card = page.locator('[data-test=legal]')
    await card.waitFor({ timeout: 15_000 })
    const hrefs = await card.locator('a').evaluateAll(as => as.map(a => a.getAttribute('href')))
    check(hrefs.includes(PRIVACY) && hrefs.includes(IMPRINT), 'Einstellungen: Karte „Rechtliches“ mit beiden Links', JSON.stringify(hrefs))
    await page.context().close()
  }
} finally {
  await restWrite(admin, 'PATCH', `organizations?id=eq.${org.id}`, { settings: settingsBefore })
}

console.log('4. without addresses nothing is shown')
{
  const ctx = await browser.newContext()
  const page = await ctx.newPage()
  await page.goto(APP + '/anmelden')
  await page.getByRole('button', { name: 'Anmelden' }).waitFor()
  await page.waitForLoadState('networkidle')
  const before = settingsBefore.privacy ?? {}
  const expected = before.policy_url || before.imprint_url ? 1 : 0
  check(await page.locator('nav[aria-label="Rechtliches"]').count() === expected, 'Anmeldung: Links nur, wenn Adressen eingetragen sind')
  await ctx.close()
}

await browser.close()
finish()
