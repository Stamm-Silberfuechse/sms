// Kassenbuch, Haushaltsplan (#309): a plan line against what was booked (difference, percent), editing, taking over the plan into the next year,
// the auditor only reads. Everything created is removed again by the cleanup (E2E…).
import { chromium } from 'playwright'
import { accounts, APP, check, dialog, finish, rest, restWrite, signIn } from './lib.mjs'

const browser = await chromium.launch()
const { page } = await signIn(browser, accounts.kasse)
const org = (await rest(page, 'organizations?select=id'))[0].id
const year = new Date().getFullYear()
const [account] = await restWrite(page, 'POST', 'ledger_accounts', { organization_id: org, name: 'E2E Plan-Konto', kind: 'bank' })
const [cat] = await restWrite(page, 'POST', 'ledger_categories', { organization_id: org, name: 'E2E Plan-Kat' })
await restWrite(page, 'POST', 'rpc/save_ledger_entry', {
  p: { organization_id: org, account_id: account.id, entry_date: `${year}-01-15`, direction: 'out', amount_cents: 30_000, text: 'E2E Plan-Ausgabe', splits: [{ category_id: cat.id, amount_cents: 30_000 }] },
  book: true,
})

console.log('1. A plan line against the actuals')
await page.goto(`${APP}/kassenbuch?tab=budget`)
await page.locator('tr', { hasText: 'E2E Plan-Kat' }).waitFor()
check((await page.locator('tr', { hasText: 'E2E Plan-Kat' }).innerText()).includes('nicht geplant'), 'what is booked without a plan shows as not planned')
await page.locator('[data-test=new-line]').click()
let d = dialog(page)
await d.locator('[data-test=line-category]').click()
await page.getByRole('listbox', { name: 'Kategorie' }).getByRole('option', { name: 'E2E Plan-Kat', exact: true }).click()
await d.locator('[data-test=line-planned] input').fill('500')
await d.getByRole('button', { name: 'Speichern' }).click()
await d.waitFor({ state: 'hidden' })
const row = page.locator('tr', { hasText: 'E2E Plan-Kat' })
await row.getByText('60 %').waitFor()
const text = (await row.innerText()).replace(/\s+/g, ' ')
check(/500,00 €/.test(text) && /300,00 €/.test(text) && /200,00 €/.test(text), 'plan 500, actual 300, difference 200', text)

console.log('2. Over the plan')
await row.getByRole('button', { name: 'Planposition bearbeiten' }).click()
d = dialog(page)
await d.locator('[data-test=line-planned] input').fill('250')
await d.getByRole('button', { name: 'Speichern' }).click()
await d.waitFor({ state: 'hidden' })
await page.locator('tr', { hasText: 'E2E Plan-Kat' }).getByText('120 %').waitFor()
check(/-50,00 €/.test((await page.locator('tr', { hasText: 'E2E Plan-Kat' }).innerText()).replace(/\s+/g, ' ')), 'the difference is negative: 50 over')

console.log('3. Taking over the plan into the next year')
await page.locator('[data-test=budget-year]').click()
await page.getByRole('option', { name: String(year + 1), exact: true }).click()
await page.locator('[data-test=copy-budget]').click()
await page.locator('tr', { hasText: 'E2E Plan-Kat' }).getByRole('button', { name: 'Planposition bearbeiten' }).waitFor()
check((await rest(page, `ledger_budgets?category_id=eq.${cat.id}&select=year`)).map(b => b.year).toSorted().join(',') === `${year},${year + 1}`, 'the line exists in both years')

console.log('4. The auditor only reads')
const auditor = await signIn(browser, accounts.pruefer)
await auditor.page.goto(`${APP}/kassenbuch?tab=budget`)
await auditor.page.locator('tr', { hasText: 'E2E Plan-Kat' }).waitFor()
check(await auditor.page.locator('[data-test=new-line]').count() === 0, 'no button for a plan line')

await browser.close()
finish()
