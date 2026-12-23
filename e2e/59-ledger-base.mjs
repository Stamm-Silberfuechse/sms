// Kassenbuch, Grundlage (#302): the treasurer creates an account, a category and an action; the auditor only reads; others do not see the
// area; the approval limit is set in the organization settings. Everything created is removed again by the cleanup (names start with E2E).
import { chromium } from 'playwright'
import { accounts, APP, check, dialog, finish, rest, signIn } from './lib.mjs'

const browser = await chromium.launch()

console.log('1. The treasurer')
const { page } = await signIn(browser, accounts.kasse)
await page.goto(`${APP}/kassenbuch?tab=accounts`)
await page.getByRole('button', { name: 'Konto anlegen' }).click()
let d = dialog(page)
await d.getByLabel('Name').fill('E2E Girokonto')
await d.getByLabel('Anfangsbestand (€)').fill('1.234,56')
await d.getByRole('button', { name: 'Speichern' }).click()
await page.locator('tr', { hasText: 'E2E Girokonto' }).waitFor()
const [acc] = await rest(page, 'ledger_accounts?name=eq.E2E%20Girokonto&select=kind,opening_cents')
check(acc?.opening_cents === 123_456 && acc.kind === 'bank', 'the account is stored with its balance in cents', JSON.stringify(acc))

// categories are a page of the area Buchungen (#53)
await page.locator('[data-test=ledger-areas]').getByRole('tab', { name: 'Buchungen' }).click()
await page.getByRole('tab', { name: 'Kategorien' }).click()
await page.getByRole('button', { name: 'Kategorie anlegen' }).click()
d = dialog(page)
await d.getByLabel('Name').fill('E2E Material')
await d.getByRole('button', { name: 'Speichern' }).click()
await page.locator('tr', { hasText: 'E2E Material' }).waitFor()

await page.getByRole('tab', { name: 'Aktionen & Fahrten' }).click()
await page.getByRole('button', { name: 'Aktion anlegen' }).click()
d = dialog(page)
await d.getByLabel('Name').fill('E2E Sommerlager')
await d.getByLabel('Budget (€)').fill('2500')
await d.getByRole('button', { name: 'Speichern' }).click()
await page.locator('tr', { hasText: 'E2E Sommerlager' }).waitFor()
const [act] = await rest(page, 'ledger_actions?name=eq.E2E%20Sommerlager&select=budget_cents,status')
check(act?.budget_cents === 250_000 && act.status === 'offen', 'the action has its budget in cents and is open', JSON.stringify(act))

console.log('2. The auditor only reads')
const auditor = await signIn(browser, accounts.pruefer)
await auditor.page.goto(`${APP}/kassenbuch?tab=accounts`)
await auditor.page.locator('tr', { hasText: 'E2E Girokonto' }).waitFor()
check(await auditor.page.getByRole('button', { name: 'Konto anlegen' }).count() === 0, 'no button to create an account')
check(await auditor.page.getByRole('button', { name: 'Konto bearbeiten' }).count() === 0, 'no button to edit')

console.log('3. Others do not see the area')
const other = await signIn(browser, accounts.fr)
check(await other.page.getByRole('link', { name: 'Kassenbuch' }).count() === 0, 'no entry in the navigation')
check((await rest(other.page, 'ledger_accounts?select=id')).length === 0, 'the table is empty for them')

console.log('4. The approval limit')
const admin = await signIn(browser, accounts.stafue)
await admin.page.goto(`${APP}/verwaltung/organisation`)
await admin.page.locator('[data-test=approval-limit] input').waitFor()
await admin.page.waitForLoadState('networkidle')
await admin.page.locator('[data-test=approval-limit] input').fill('1234,56')
await admin.page.getByRole('button', { name: 'Speichern' }).first().click()
await admin.page.waitForTimeout(1500)
const [org] = await rest(admin.page, 'organizations?select=settings')
check(org.settings?.ledger?.approval_limit_cents === 123_456, 'the limit is stored in cents', JSON.stringify(org.settings?.ledger))
check(await admin.page.getByRole('link', { name: 'Kassenbuch' }).count() === 1, 'the Stammesführung sees the Kassenbuch')

await browser.close()
finish()
