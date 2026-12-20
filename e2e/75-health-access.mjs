// Gesundheitsdaten nach Bedarf (#248): die Stammesführung vergibt die Einsicht beim Termin; Kassenwart und Führungsrunde sehen nichts Fremdes.
import { chromium } from 'playwright'
import { accounts, APP, check, finish, rest, signIn } from './lib.mjs'

const browser = await chromium.launch()
const { page, errors } = await signIn(browser, accounts.stafue)
const [kid] = await rest(page, 'persons?external_ref=eq.person-h1-c1&select=id,first_name,last_name')
const [event] = await rest(page, 'events?select=id,title&order=starts_at.desc&limit=1')

console.log('1. The Stammesführung hands out the right at an event')
await page.goto(`${APP}/termine/${event.id}`)
const card = page.locator('[data-test=event-health-access]')
await card.waitFor({ timeout: 15_000 })
check(true, 'the event page has the card')
await card.getByLabel('Person hinzufügen').fill(kid.last_name)
await page.getByRole('option', { name: `${kid.first_name} ${kid.last_name}` }).first().click()
await card.locator('[data-test=health-grant]').first().waitFor({ timeout: 10_000 })
const rows = await rest(page, `event_health_access?event_id=eq.${event.id}&select=person_id`)
check(rows.length === 1 && rows[0].person_id === kid.id, 'the grant is stored', JSON.stringify(rows))

console.log('2. It can be taken back')
await card.getByLabel(/Einsicht für .* beenden/).click()
await page.waitForFunction(() => document.querySelectorAll('[data-test=health-grant]').length === 0)
check((await rest(page, `event_health_access?event_id=eq.${event.id}&select=person_id`)).length === 0, 'the grant is gone')

console.log('3. The Kassenwart sees no health data and has no card')
const kasse = await signIn(browser, accounts.kasse)
check((await rest(kasse.page, 'person_details?section=eq.health&select=person_id')).length === 0, 'no health data for the Kassenwart')
check((await rest(kasse.page, 'emergency_contacts?select=id')).length === 0, 'no emergency contacts for the Kassenwart')
await kasse.page.goto(`${APP}/termine/${event.id}`)
await kasse.page.waitForLoadState('networkidle')
check(await kasse.page.locator('[data-test=event-health-access]').count() === 0, 'and the event page has no such card')
await kasse.page.context().close()

check(errors.length === 0, 'no request errors', errors.join(' / '))
await page.context().close()
await browser.close()
finish()
