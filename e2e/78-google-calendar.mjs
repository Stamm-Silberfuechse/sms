// Google Calendar copy (#8): the administration uploads the key of a service account (stored encrypted, only its address comes back),
// links a calendar with a Google calendar id and can disconnect again. No call reaches Google: the test calendar has no events, so a
// run has nothing to send, and the access check is not clicked. The sync itself is tested in deploy/api/test/calendar-sync.test.js.
import { generateKeyPairSync } from 'node:crypto'
import { writeFileSync } from 'node:fs'
import { chromium } from 'playwright'
import { accounts, APP, check, dialog, finish, rest, shot, signIn } from './lib.mjs'

const email = `sms-e2e-${Date.now()}@e2e-project.iam.gserviceaccount.com`
const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 })
writeFileSync('/tmp/e2e-key.json', JSON.stringify({ type: 'service_account', client_email: email, private_key: privateKey.export({ type: 'pkcs8', format: 'pem' }) }))
writeFileSync('/tmp/e2e-wrong.json', JSON.stringify({ type: 'authorized_user', client_id: 'x' }))

const browser = await chromium.launch()
const { page, errors } = await signIn(browser, accounts.admin)
await page.goto(`${APP}/verwaltung/organisation?tab=calendars`)
const card = page.locator('[data-test=google-calendar]')
await card.waitFor({ timeout: 15_000 })
check((await card.innerText()).includes('Dienstkonto') && await card.locator('ol li').count() === 4, 'the card explains the four steps')

await card.locator('[data-test=google-key-input]').setInputFiles('/tmp/e2e-wrong.json')
await page.locator('.v-snackbar').getByText(/kein Schlüssel eines Google-Dienstkontos/).first().waitFor({ timeout: 10_000 })
check(true, 'a file that is not a service account key is refused')

await card.locator('[data-test=google-key-input]').setInputFiles('/tmp/e2e-key.json')
await card.locator('[data-test=google-client-email]').waitFor({ timeout: 10_000 })
check((await card.locator('[data-test=google-client-email]').innerText()).trim() === email, 'the address to share the calendars with is shown')
check(!(await page.content()).includes('PRIVATE KEY'), 'the key itself never comes back')
await shot(page, 'google-calendar')

// a calendar linked to a Google calendar, without place and description
await page.getByRole('button', { name: 'Kalender' }).last().click()
const d = dialog(page)
await d.getByLabel('Name').fill('E2E Google')
await d.locator('[data-test=google-calendar-id] input').fill('kein gültiger Wert')
await d.getByRole('button', { name: 'Speichern' }).click()
await d.getByText('Keine gültige Kalender-ID').waitFor()
check(true, 'an invalid calendar id is refused in the form')
await d.locator('[data-test=google-calendar-id] input').fill('e2e123@group.calendar.google.com')
await d.getByLabel('Ort und Beschreibung mitschicken').click()
await d.getByRole('button', { name: 'Speichern' }).click()
await page.locator('.v-snackbar').getByText('Gespeichert').first().waitFor({ timeout: 10_000 })
const [cal] = await rest(page, 'calendars?name=eq.E2E%20Google&select=id,google_calendar_id,google_details')
check(cal?.google_calendar_id === 'e2e123@group.calendar.google.com' && cal.google_details === false, 'the link and the switch are stored', JSON.stringify(cal))
const row = card.locator('[data-test=google-calendar-row]', { hasText: 'E2E Google' })
await row.waitFor({ timeout: 10_000 })
check((await row.innerText()).includes('nur Titel und Zeit'), 'the card lists the linked calendar')

// taking over earlier Google calendars (#58): the dialog checks its form (the preview itself would ask Google)
await card.locator('[data-test=google-import]').click()
const imp = page.locator('[data-test=google-import-dialog]')
await imp.waitFor()
await imp.locator('[data-test=import-source] input').fill('kein wert')
await imp.getByRole('button', { name: 'Vorschau' }).click()
await imp.getByText('Keine gültige Kalender-ID').waitFor()
check(await imp.getByText('Bitte wählen').count() === 1, 'the import asks for the old calendar id and the SMS calendar')
await imp.getByRole('button', { name: 'Abbrechen' }).click()

// the key is not readable through the database
check((await rest(page, 'google_calendar_settings?select=client_email')).length === 0, 'the settings table is closed to the app')

await card.getByRole('button', { name: 'Trennen' }).click()
await dialog(page).getByRole('button', { name: 'Trennen' }).click()
await card.getByRole('button', { name: 'Schlüssel (JSON) hochladen' }).waitFor({ timeout: 10_000 })
check(true, 'disconnecting forgets the key')

check(errors.filter(e => !e.includes('google-calendar')).length === 0, 'no request errors', errors.join(' / '))
await browser.close()
finish()
