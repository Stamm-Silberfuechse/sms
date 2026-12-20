// Kassenbuch, Vier-Augen-Freigabe und Jahresabschluss (#305): a booking over the limit is submitted, sent back with a reason, submitted again and
// approved by the Stammesführung; the treasurer can not approve; a closed year takes no bookings until it is reopened. Everything created is
// removed again by the cleanup (names start with E2E; the limit is reset to what it was).
import { chromium } from 'playwright'
import { accounts, APP, check, dialog, finish, rest, restWrite, signIn } from './lib.mjs'

const browser = await chromium.launch()
const kasse = await signIn(browser, accounts.kasse)
const stafue = await signIn(browser, accounts.stafue)
const org = (await rest(kasse.page, 'organizations?select=id'))[0].id

// the limit: 1.234,56 € (the cleanup recognizes it)
const [{ settings }] = await rest(stafue.page, 'organizations?select=settings')
await restWrite(stafue.page, 'PATCH', `organizations?id=eq.${org}`, { settings: { ...settings, ledger: { approval_limit_cents: 123_456 } } })
const [account] = await restWrite(kasse.page, 'POST', 'ledger_accounts', { organization_id: org, name: 'E2E Freigabe-Konto', kind: 'bank' })
const [category] = await restWrite(kasse.page, 'POST', 'ledger_categories', { organization_id: org, name: 'E2E Freigabe-Kategorie' })
async function attempt (fn) {
  try {
    return await fn()
  } catch (error) {
    return { failed: String(error.message ?? error) }
  }
}
function book (page, date, cents, text) {
  return restWrite(page, 'POST', 'rpc/save_ledger_entry', {
    p: { organization_id: org, account_id: account.id, entry_date: date, direction: 'out', amount_cents: cents, text, splits: [{ category_id: category.id, amount_cents: cents }] },
    book: true,
  })
}

console.log('1. Over the limit a booking waits')
const small = await book(kasse.page, '2026-05-01', 100_000, 'E2E Klein')
check(small.status === 'booked', 'below the limit it is booked at once', JSON.stringify(small))
const big = await book(kasse.page, '2026-05-02', 200_000, 'E2E Groß')
check(big.status === 'pending' && big.receipt_no === null, 'from the limit it is submitted, without a number', JSON.stringify(big))
await kasse.page.goto(`${APP}/kassenbuch?tab=entries`)
const kRow = kasse.page.locator('tr', { hasText: 'E2E Groß' })
await kRow.getByText('wartet auf Freigabe').waitFor()
check(await kRow.locator('[data-test=approve]').count() === 0, 'the treasurer has no approve button')
check(await kRow.locator('[data-test=withdraw]').count() === 1, 'but can withdraw it')

console.log('2. The Stammesführung sends it back, the treasurer submits it again')
await stafue.page.goto(`${APP}/kassenbuch?tab=entries`)
let sRow = stafue.page.locator('tr', { hasText: 'E2E Groß' })
await sRow.locator('[data-test=reject]').click()
await dialog(stafue.page).locator('[data-test=reject-note] input').fill('Beleg fehlt')
await dialog(stafue.page).getByRole('button', { name: 'Zurückweisen' }).click()
await sRow.getByText('Zurückgewiesen: Beleg fehlt').waitFor()
check(true, 'the reason shows at the draft')
const again = await restWrite(kasse.page, 'POST', 'rpc/book_ledger_entry', { entry: (await rest(kasse.page, 'ledger_entries?text=eq.E2E%20Gro%C3%9F&select=id'))[0].id })
check(again.status === 'pending', 'submitted again', JSON.stringify(again))
const own = await attempt(async () => restWrite(kasse.page, 'POST', 'rpc/approve_ledger_entry', { entry: (await rest(kasse.page, 'ledger_entries?text=eq.E2E%20Gro%C3%9F&select=id'))[0].id }))
check(own.failed?.includes('403'), 'the treasurer can not approve', JSON.stringify(own).slice(0, 120))

console.log('3. Approval')
await stafue.page.reload()
sRow = stafue.page.locator('tr', { hasText: 'E2E Groß' })
await sRow.locator('[data-test=approve]').click()
await sRow.getByText('wartet auf Freigabe').waitFor({ state: 'detached' })
const [done] = await rest(stafue.page, 'ledger_entries?text=eq.E2E%20Gro%C3%9F&select=status,receipt_no,approved_by')
check(done.status === 'booked' && done.receipt_no > 0 && !!done.approved_by, 'booked with a number and the approver', JSON.stringify(done))

console.log('4. Closing a year')
await book(kasse.page, '2025-06-01', 500, 'E2E Altjahr')
await kasse.page.goto(`${APP}/kassenbuch?tab=years`)
await kasse.page.locator('tr', { hasText: '2025' }).locator('[data-test=close-year]').click()
await dialog(kasse.page).locator('[data-test=year-note] input').fill('E2E Kassenprüfung')
await dialog(kasse.page).getByRole('button', { name: 'Abschließen' }).click()
await kasse.page.locator('tr', { hasText: '2025' }).getByText('Abgeschlossen am').waitFor()
const late = await attempt(() => book(kasse.page, '2025-07-01', 300, 'E2E Zu spät'))
check(late.failed?.includes('abgeschlossen'), 'nothing can be booked into the closed year', JSON.stringify(late).slice(0, 140))
check(await kasse.page.locator('tr', { hasText: '2025' }).locator('[data-test=reopen-year]').count() === 0, 'the treasurer can not reopen it')

await stafue.page.goto(`${APP}/kassenbuch?tab=years`)
await stafue.page.locator('tr', { hasText: '2025' }).locator('[data-test=reopen-year]').click()
await dialog(stafue.page).locator('[data-test=year-note] input').fill('E2E Beleg nachgetragen')
await dialog(stafue.page).getByRole('button', { name: 'Wieder öffnen' }).click()
await stafue.page.locator('tr', { hasText: '2025' }).getByText('Offen', { exact: true }).waitFor()
const after = await book(kasse.page, '2025-07-01', 300, 'E2E Nachgetragen')
check(after.status === 'booked', 'after reopening it works again', JSON.stringify(after))

await browser.close()
finish()
