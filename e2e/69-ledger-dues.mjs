// Kassenbuch, Beiträge und Teilnehmergebühren (#312): an open yearly fee, a booked transfer pays it (assigned in the list), the assignment is undone; the
// auditor without fee rights does not see the tab. Everything created is removed again by the cleanup (E2E…; the person takes its fee entry along).
import { chromium } from 'playwright'
import { accounts, APP, check, dialog, finish, rest, restWrite, signIn } from './lib.mjs'

const browser = await chromium.launch()
const { page } = await signIn(browser, accounts.kasse)
const org = (await rest(page, 'organizations?select=id'))[0].id
// the Stammesführung may create members (the treasurer may only read them)
const stafue = await signIn(browser, accounts.stafue)
const year = new Date().getFullYear()
const [person] = await restWrite(stafue.page, 'POST', 'persons', { organization_id: org, first_name: 'E2E-Anna', last_name: 'E2E Zahler', status: 'active' })
const [feeYear] = await rest(page, `fee_years?year=eq.${year}&select=amount`)
if (!feeYear) {
  await restWrite(page, 'POST', 'fee_years', { organization_id: org, year, amount: 120 })
}
const [entry] = await restWrite(page, 'POST', 'fee_entries', { organization_id: org, year, person_id: person.id, months: 12, amount: 120 })
const [account] = await restWrite(page, 'POST', 'ledger_accounts', { organization_id: org, name: 'E2E Beitrags-Konto', kind: 'bank' })
const [cat] = await restWrite(page, 'POST', 'ledger_categories', { organization_id: org, name: 'E2E Beitrags-Kat' })
await restWrite(page, 'POST', 'rpc/save_ledger_entry', {
  p: { organization_id: org, account_id: account.id, entry_date: `${year}-03-05`, direction: 'in', amount_cents: 12_000, text: 'E2E Überweisung Zahler', splits: [{ category_id: cat.id, amount_cents: 12_000 }] },
  book: true,
})

console.log('1. An open yearly fee')
await page.goto(`${APP}/kassenbuch?tab=dues`)
await page.getByPlaceholder('Name suchen').fill('E2E Zahler')
const row = page.locator('tr', { hasText: 'E2E Zahler' })
await row.waitFor()
const text = (await row.innerText()).replace(/\s+/g, ' ')
check(/120,00 €/.test(text) && /offen/.test(text), 'the fee of 120 euros is open', text)

console.log('2. A transfer pays it')
await row.locator('[data-test=assign-payment]').click()
const d = dialog(page)
await d.locator('[data-test=pick-entry]').waitFor()
check((await d.locator('[data-test=pick-entry]').innerText()).includes('E2E Überweisung Zahler'), 'the matching booking is offered first')
await d.getByRole('button', { name: 'Zuordnen' }).click()
await d.waitFor({ state: 'hidden' })
await page.locator('[data-test="dues-sums"]').waitFor()
await page.locator('tr', { hasText: 'E2E Zahler' }).waitFor({ state: 'detached' })
check(true, 'it leaves the list of open claims')
const [paid] = await rest(page, `fee_entries?id=eq.${entry.id}&select=paid_on,payment_method,paid_entry_id`)
check(paid.payment_method === 'transfer' && paid.paid_entry_id !== null && paid.paid_on === `${year}-03-05`, 'the fee is paid by the booking', JSON.stringify(paid))

console.log('3. Undo')
await page.getByText('Bezahlt', { exact: true }).click()
await page.locator('tr', { hasText: 'E2E Zahler' }).getByRole('button', { name: 'Zuordnung lösen' }).click()
await page.locator('tr', { hasText: 'E2E Zahler' }).waitFor({ state: 'detached' })
check((await rest(page, `fee_entries?id=eq.${entry.id}&select=paid_entry_id`))[0].paid_entry_id === null, 'the link is gone, the fee is open again')

console.log('4. The auditor')
const auditor = await signIn(browser, accounts.pruefer)
await auditor.page.goto(`${APP}/kassenbuch`)
await auditor.page.locator('[data-test=open-points]').waitFor()
check(await auditor.page.getByRole('tab', { name: /Beiträge/ }).count() === 0, 'no tab for those without fee rights')
check(await auditor.page.locator('[data-test=open-fees_open]').count() === 0, 'and no card on the dashboard')

await browser.close()
finish()
