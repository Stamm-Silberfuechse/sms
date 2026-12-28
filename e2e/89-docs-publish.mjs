// Dokumentation veröffentlichen (#97): an administrator publishes from Verwaltung → Datenschutz; the handbook and the filled-in imprint
// and privacy notice appear under DOCS_PUBLISH_URL (dev: /doku-vorschau/), a second publication switches to a new build, empty privacy
// links then point at the published pages, the activity log has an entry, and someone without org.admin is refused. Needs an
// installation set up for publishing (dev is); otherwise the spec only checks that the card explains why. Settings restored at the end.
import { chromium } from 'playwright'
import { accessToken, accounts, apiCall, APP, check, finish, rest, restWrite, shot, signIn } from './lib.mjs'

const browser = await chromium.launch()
const { page: admin } = await signIn(browser, accounts.admin)
const [org] = await rest(admin, 'organizations?select=id,slug,settings&slug=eq.silberfuechse')
const settingsBefore = org.settings ?? {}
await restWrite(admin, 'PATCH', `organizations?id=eq.${org.id}`, {
  settings: { ...settingsBefore, legal: { holder: 'Pfadfinderstamm Musterfüchse', city: '12345 Musterstadt' }, privacy: { ...settingsBefore.privacy, policy_url: '', imprint_url: '' } },
})

try {
  const status = await apiCall(admin, 'GET', `/api/docs/status?org=${org.id}`)
  await admin.goto(APP + '/verwaltung/datenschutz')
  const card = admin.locator('[data-test=docs-publish]')
  await card.waitFor({ timeout: 15_000 })
  if (status.enabled) {
    console.log('1. publish')
    for (const round of [1, 2]) {
      await card.getByRole('button', { name: 'Veröffentlichen' }).click()
      await admin.locator('.v-overlay--active').getByRole('button', { name: 'Veröffentlichen' }).click()
      await admin.getByText(/^Veröffentlicht/).first().waitFor({ timeout: 30_000 })
      await card.locator('[data-test=docs-current]').waitFor()
      check(true, `Veröffentlichung ${round}`)
    }
    const after = await apiCall(admin, 'GET', `/api/docs/status?org=${org.id}`)
    check(after.current?.build && after.current.build !== status.current?.build, 'ein neuer Build ist aktuell', after.current?.build)
    await shot(admin, '89-veroeffentlicht')

    console.log('2. the published site')
    const page = await (await browser.newContext()).newPage()
    const home = await page.goto(`${after.url}/`)
    check(home.status() === 200 && (await page.title()).includes('SMS'), 'Handbuch erreichbar', await page.title())
    await page.goto(`${after.url}/impressum.html`)
    check(await page.getByText('Pfadfinderstamm Musterfüchse').count() > 0, 'Impressum mit den Angaben der Organisation')
    check(await page.locator('[data-legal=city]').count() === 0 && await page.locator('[data-legal=street]').count() > 0,
      'ausgefüllt, was eingetragen ist; der Rest bleibt Platzhalter')
    const info = await (await page.request.get(`${after.url}/publish.json`)).json()
    check(info.version && !JSON.stringify(info).includes('@'), 'publish.json: Zeit und Version, keine Person', JSON.stringify(info))
    await page.context().close()

    console.log('3. settings and log')
    const [saved] = await rest(admin, `organizations?select=settings&id=eq.${org.id}`)
    check(saved.settings.privacy?.imprint_url === `${after.url}/impressum.html` && saved.settings.privacy?.policy_url === `${after.url}/datenschutz.html`,
      'leere Adressen zeigen jetzt auf die veröffentlichten Seiten', JSON.stringify(saved.settings.privacy))
    const log = await rest(admin, 'rpc/activity_entries?' + new URLSearchParams({ org: org.id, q: 'Dokumentation', lim: '10' }))
    check(log.filter(e => e.action === 'docs.publish').length >= 2, 'Protokoll: beide Veröffentlichungen', JSON.stringify(log.map(e => e.action)))
  } else {
    check((await card.innerText()).includes('nicht zum Veröffentlichen eingerichtet'), 'ohne Einrichtung: die Karte erklärt es, kein Knopf')
  }

  console.log('4. not for everyone')
  const { page: fr } = await signIn(browser, accounts.fr)
  const token = await accessToken(fr)
  const refused = (await fr.request.post(`${APP}/api/docs/publish`, { headers: { authorization: `Bearer ${token}` }, data: { org: org.id } })).status()
  check(refused === 403, 'Führungsrunde ohne org.admin: 403', String(refused))
} finally {
  await restWrite(admin, 'PATCH', `organizations?id=eq.${org.id}`, { settings: settingsBefore })
}

await browser.close()
finish()
