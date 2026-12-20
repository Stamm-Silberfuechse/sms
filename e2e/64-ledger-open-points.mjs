// Kassenbuch, Offene Punkte (#307): the dashboard counts bookings without a receipt and drafts, a card leads to the matching list, the count
// follows when a receipt is attached; the auditor sees the dashboard, others do not. Everything created is removed again by the cleanup (E2E…).
import { chromium } from 'playwright'
import { accounts, APP, check, finish, rest, restWrite, signIn } from './lib.mjs'

const PDF = Buffer.from('%PDF-1.4\n1 0 obj\n<<>>\nendobj\n')
const browser = await chromium.launch()
const { page } = await signIn(browser, accounts.kasse)
const org = (await rest(page, 'organizations?select=id'))[0].id
const [account] = await restWrite(page, 'POST', 'ledger_accounts', { organization_id: org, name: 'E2E Offen-Konto', kind: 'bank' })
const [category] = await restWrite(page, 'POST', 'ledger_categories', { organization_id: org, name: 'E2E Offen-Kategorie' })
function save (text, book) {
  return restWrite(page, 'POST', 'rpc/save_ledger_entry', {
    p: { organization_id: org, account_id: account.id, entry_date: '2026-06-01', direction: 'out', amount_cents: 700, text, splits: [{ category_id: category.id, amount_cents: 700 }] },
    book,
  })
}
const counts = () => restWrite(page, 'POST', 'rpc/ledger_open_points', { org })
const before = await counts()
await save('E2E Offen Gebucht', true)
await save('E2E Offen Entwurf', false)

console.log('1. The dashboard')
await page.goto(`${APP}/kassenbuch`)
const card = page.locator('[data-test=open-no_receipt]')
await card.waitFor()
const shown = Number((await card.innerText()).match(/^\d+/)?.[0])
check(shown === before.no_receipt + 1, 'the card counts the booking without a receipt', `${shown} of ${before.no_receipt + 1}`)
check((await page.locator('[data-test=open-drafts]').innerText()).startsWith(String(before.drafts + 1)), 'and the draft')

console.log('2. The card leads to the matching list')
await page.locator('[data-test=show-no_receipt]').click()
await page.locator('tr', { hasText: 'E2E Offen Gebucht' }).waitFor()
check(await page.locator('tr', { hasText: 'E2E Offen Entwurf' }).count() === 0, 'only booked entries without a receipt are listed')

console.log('3. A receipt takes it off the list of open points')
await page.locator('tr', { hasText: 'E2E Offen Gebucht' }).locator('[data-test=receipts-btn]').click()
await page.locator('[data-test=receipts-dialog] [data-test=receipt-input]').setInputFiles({ name: 'beleg.pdf', mimeType: 'application/pdf', buffer: PDF })
await page.locator('[data-test="receipt-beleg.pdf"]').waitFor()
check((await counts()).no_receipt === before.no_receipt, 'the count is back where it was')

console.log('4. Who sees it')
const auditor = await signIn(browser, accounts.pruefer)
await auditor.page.goto(`${APP}/kassenbuch`)
await auditor.page.locator('[data-test=open-points]').waitFor()
check(true, 'the auditor sees the dashboard')
const other = await signIn(browser, accounts.fr)
check(await other.page.getByRole('link', { name: 'Kassenbuch' }).count() === 0, 'others have no entry in the navigation')

await browser.close()
finish()
