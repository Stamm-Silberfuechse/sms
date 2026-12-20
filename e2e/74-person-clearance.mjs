// Führungszeugnis (#229): am Mitglied wird nur die Einsichtnahme eingetragen (kein Dateiupload), nur mit documents.read/write sichtbar.
import { chromium } from 'playwright'
import { accounts, APP, check, dialog, finish, rest, signIn } from './lib.mjs'

const browser = await chromium.launch()
const { page, errors } = await signIn(browser, accounts.stafue)
const [kid] = await rest(page, 'persons?external_ref=eq.person-h1-c1&select=id,organization_id')

console.log('1. The Stammesführung records an inspection')
await page.goto(`${APP}/mitglieder/${kid.id}`)
const card = page.locator('[data-test=person-clearance]')
await card.waitFor({ timeout: 15_000 })
check(true, 'the member page has a card for it')
await card.locator('[data-test=clearance-add]').click()
await dialog(page).locator('[data-test=clearance-certificate] input').fill('01/03/2026')
await dialog(page).getByRole('button', { name: 'Speichern' }).click()
await card.locator('.v-list-item').first().waitFor({ timeout: 10_000 })
const text = await card.locator('.v-list-item').first().innerText()
check(text.includes('keine einschlägige Verurteilung'), 'it is listed without a conviction', text.replaceAll('\n', ' '))
const rows = await rest(page, `person_clearances?person_id=eq.${kid.id}&select=id,review_on,certificate_date`)
check(rows.length === 1 && rows[0].review_on.startsWith('2031'), 'the next look defaults to five years after the certificate', JSON.stringify(rows))

console.log('2. Others do not see it')
const parent = await signIn(browser, accounts.parent)
check((await rest(parent.page, 'person_clearances?select=id')).length === 0, 'a parent sees no records')
await parent.page.context().close()

await card.locator('[aria-label=Löschen]').click()
await dialog(page).getByRole('button', { name: 'Löschen' }).click()
await card.getByText('Noch keine Einsichtnahme').waitFor({ timeout: 10_000 })
check(true, 'a record can be deleted again')
check(errors.length === 0, 'no request errors', errors.join(' / '))
await page.context().close()
await browser.close()
finish()
