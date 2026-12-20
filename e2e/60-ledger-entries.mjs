// Kassenbuch, Buchungen (#303): a booking with a split over two actions gets a receipt number, is frozen, can be reversed; a transfer moves money
// between accounts; the auditor sees but does not change. Everything created is removed again by the cleanup (names start with E2E).
import { chromium } from 'playwright'
import { accounts, APP, check, dialog, finish, rest, restWrite, signIn } from './lib.mjs'

const browser = await chromium.launch()
const { page } = await signIn(browser, accounts.kasse)
const org = (await rest(page, 'organizations?select=id'))[0].id
for (const name of ['E2E Giro', 'E2E Bar']) {
  await restWrite(page, 'POST', 'ledger_accounts', { organization_id: org, name, kind: name.endsWith('Bar') ? 'bar' : 'bank' })
}
for (const name of ['E2E Lager A', 'E2E Lager B']) {
  await restWrite(page, 'POST', 'ledger_actions', { organization_id: org, name })
}

console.log('1. A booking split over two actions')
await page.goto(`${APP}/kassenbuch?tab=entries`)
await page.locator('[data-test=new-entry]').click()
let d = dialog(page)
await d.locator('[data-test=entry-account]').click()
await page.getByRole('listbox', { name: 'Konto' }).getByRole('option', { name: 'E2E Giro', exact: true }).click()
await d.locator('[data-test=entry-amount] input').fill('90,00')
await d.locator('[data-test=entry-text] input').fill('E2E Großeinkauf')
await d.locator('[data-test=split-action]').first().click()
await page.getByRole('option', { name: 'E2E Lager A' }).click()
await d.getByRole('button', { name: 'Aufteilen' }).click()
await d.locator('[data-test=split-action]').nth(1).click()
await page.getByRole('option', { name: 'E2E Lager B' }).click()
await d.getByLabel('Teilbetrag (€)').nth(0).fill('60,00')
await d.getByLabel('Teilbetrag (€)').nth(1).fill('20,00')
await d.getByRole('button', { name: 'Buchen' }).click()
await page.waitForTimeout(800)
check(await d.isVisible(), 'a split that does not add up is not booked')
await d.getByLabel('Teilbetrag (€)').nth(1).fill('30,00')
await d.getByRole('button', { name: 'Buchen' }).click()
await d.waitFor({ state: 'hidden' })
const row = page.locator('tr', { hasText: 'E2E Großeinkauf' })
await row.waitFor()
const [e] = await rest(page, 'ledger_entries?text=eq.E2E%20Gro%C3%9Feinkauf&select=status,receipt_no,amount_cents,ledger_splits(amount_cents)')
check(e?.status === 'booked' && e.receipt_no >= 1 && e.amount_cents === 9000, 'booked with a receipt number', JSON.stringify(e))
check(e?.ledger_splits.map(s => s.amount_cents).toSorted().join(',') === '3000,6000', 'two splits of 60 and 30 euros')
check(await row.getByRole('button', { name: 'Entwurf bearbeiten' }).count() === 0, 'no editing of a booked entry')

console.log('2. A draft and the duplicate warning')
await page.locator('[data-test=new-entry]').click()
d = dialog(page)
await d.locator('[data-test=entry-account]').click()
await page.getByRole('listbox', { name: 'Konto' }).getByRole('option', { name: 'E2E Giro', exact: true }).click()
await d.locator('[data-test=entry-amount] input').fill('12,50')
await d.locator('[data-test=entry-text] input').fill('E2E Entwurf')
await d.getByRole('button', { name: 'Als Entwurf speichern' }).click()
await d.waitFor({ state: 'hidden' })
const draftRow = page.locator('tr', { hasText: 'E2E Entwurf' })
await draftRow.waitFor()
check(await draftRow.getByText('Entwurf', { exact: true }).count() === 1, 'the draft shows no receipt number')
await draftRow.getByRole('button', { name: 'Entwurf löschen' }).click()
await page.getByRole('button', { name: 'Löschen', exact: true }).click()
await draftRow.waitFor({ state: 'detached' })

for (const n of [1, 2]) {
  await page.locator('[data-test=new-entry]').click()
  d = dialog(page)
  await d.locator('[data-test=entry-account]').click()
  await page.getByRole('listbox', { name: 'Konto' }).getByRole('option', { name: 'E2E Giro', exact: true }).click()
  await d.locator('[data-test=entry-amount] input').fill('5,00')
  await d.locator('[data-test=entry-text] input').fill('E2E Dublette')
  await d.getByRole('button', { name: 'Als Entwurf speichern' }).click()
  if (n === 1) {
    await d.waitFor({ state: 'hidden' })
  } else {
    await page.getByText('Mögliche Dublette').waitFor()
    check(true, 'the same date, amount and text raise a warning')
    await page.getByRole('button', { name: 'Abbrechen' }).last().click()
    await d.getByRole('button', { name: 'Abbrechen' }).click()
  }
}

console.log('3. Reversal')
await row.getByRole('button', { name: 'Stornieren' }).click()
await page.getByRole('button', { name: 'Stornieren' }).last().click()
await page.locator('tr', { hasText: 'Storno zu' }).first().waitFor()
const [orig] = await rest(page, 'ledger_entries?text=eq.E2E%20Gro%C3%9Feinkauf&select=status')
check(orig.status === 'reversed', 'the original is marked as reversed and stays')

console.log('4. Transfer')
await page.getByRole('button', { name: 'Umbuchung' }).click()
d = dialog(page)
await d.locator('[data-test=transfer-from]').click()
await page.getByRole('listbox', { name: 'Von Konto' }).getByRole('option', { name: 'E2E Giro', exact: true }).click()
await d.locator('[data-test=transfer-to]').click()
await page.getByRole('listbox', { name: 'Auf Konto' }).getByRole('option', { name: 'E2E Bar' }).click()
await d.getByLabel('Betrag (€)').fill('200')
await d.getByLabel('Buchungstext').fill('E2E Bargeld abgehoben')
await d.getByRole('button', { name: 'Umbuchen' }).click()
await d.waitFor({ state: 'hidden' })
await page.locator('tr', { hasText: 'E2E Bargeld abgehoben' }).first().waitFor()
const moves = await rest(page, 'ledger_entries?text=eq.E2E%20Bargeld%20abgehoben&select=direction,amount_cents')
check(moves.length === 2 && moves.map(m => m.direction).toSorted().join(',') === 'in,out', 'one expense and one income', JSON.stringify(moves))

console.log('5. The auditor only sees')
const auditor = await signIn(browser, accounts.pruefer)
await auditor.page.goto(`${APP}/kassenbuch?tab=entries`)
await auditor.page.locator('tr', { hasText: 'E2E Großeinkauf' }).waitFor()
check(await auditor.page.locator('[data-test=new-entry]').count() === 0, 'no button for a new booking')
check(await auditor.page.getByRole('button', { name: 'Stornieren' }).count() === 0, 'no reversal')

await browser.close()
finish()
