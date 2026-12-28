// Angaben für Impressum und Datenschutzerklärung (#96): the administration enters them under Verwaltung → Datenschutz, the preview
// (sms-api /api/public/legal/<org>/<page>) shows them instead of the placeholders, an empty detail stays a placeholder, markup arrives as
// text, and the page fits a phone. The organization's settings are restored at the end.
import { chromium } from 'playwright'
import { accounts, APP, check, finish, rest, restWrite, shot, signIn } from './lib.mjs'

const browser = await chromium.launch()
const { page: admin } = await signIn(browser, accounts.admin)
const [org] = await rest(admin, 'organizations?select=id,slug,settings&slug=eq.silberfuechse')
const settingsBefore = org.settings ?? {}
await restWrite(admin, 'PATCH', `organizations?id=eq.${org.id}`, { settings: { ...settingsBefore, legal: {} } })

const VALUES = {
  'Träger': 'Pfadfinderstamm Musterfüchse <script>x</script>',
  'Vertreten durch': 'Erika Mustermann',
  'Rechtsform': 'nicht eingetragener Verein',
  'Vorstand': 'Erika Mustermann (Vorsitzende)\nMax Muster',
  'PLZ Ort': '12345 Musterstadt',
  'E-Mail': 'vorstand@example.invalid',
  'Weiterer Kontakt (Telefon oder Kontaktformular)': '0123 456789',
}

try {
  console.log('1. enter the details')
  await admin.goto(APP + '/verwaltung/datenschutz')
  const card = admin.locator('[data-test=legal-details]')
  await card.waitFor({ timeout: 15_000 })
  for (const [label, value] of Object.entries(VALUES)) {
    await card.getByLabel(label, { exact: true }).fill(value)
  }
  await card.getByRole('button', { name: 'Speichern' }).click()
  await admin.getByText('Gespeichert').first().waitFor()
  const [saved] = await rest(admin, `organizations?select=settings&id=eq.${org.id}`)
  check(saved.settings.legal?.city === '12345 Musterstadt' && saved.settings.privacy?.policy_url === settingsBefore.privacy?.policy_url,
    'gespeichert unter settings.legal, die übrigen Einstellungen bleiben', JSON.stringify(saved.settings.legal))
  await shot(admin, '88-angaben')

  console.log('2. the preview')
  const href = await card.getByRole('link', { name: 'Vorschau Impressum' }).getAttribute('href')
  check(href === `/api/public/legal/${org.slug}/impressum.html`, 'Vorschau-Link', href)
  const anon = await browser.newContext({ viewport: { width: 360, height: 740 } })
  const page = await anon.newPage()
  const res = await page.goto(APP + href)
  check(res.status() === 200, 'Impressum ohne Anmeldung erreichbar')
  const body = await page.content()
  check(body.includes('Pfadfinderstamm Musterfüchse &lt;script&gt;'), 'Werte als Text, nicht als Markup')
  check(await page.locator('li', { hasText: 'Max Muster' }).count() === 1, 'Vorstand: eine Person je Punkt')
  check(await page.locator('[data-legal=street]').count() === 2, 'leere Straße bleibt Platzhalter')
  check(await page.locator('[data-legal=city]').count() === 0, 'PLZ Ort ausgefüllt')
  check(!body.includes('Heyder') && !body.includes('<!--'), 'keine festen Namen, keine Kommentare der Vorlage')
  check(!(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)), 'Handy: nichts ragt über den Rand')
  await shot(page, '88-impressum-handy')
  await page.getByRole('link', { name: 'Zur Datenschutzerklärung' }).click()
  await page.waitForURL(/datenschutz\.html/)
  check(await page.locator('address', { hasText: 'Erika Mustermann' }).count() === 1, 'Datenschutzerklärung: Verantwortlicher ausgefüllt')
  await anon.close()
} finally {
  await restWrite(admin, 'PATCH', `organizations?id=eq.${org.id}`, { settings: settingsBefore })
}

await browser.close()
finish()
