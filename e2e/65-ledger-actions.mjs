// Kassenbuch, Aktionen und Fahrten (#308): sums per action (a split purchase counts for both), the detail with the breakdown by category, the trip
// settlement (cost per participant, recommended fee) and the jump to the bookings. Everything created is removed again by the cleanup (E2E…).
import { chromium } from 'playwright'
import { accounts, APP, check, finish, rest, restWrite, signIn } from './lib.mjs'

const browser = await chromium.launch()
const { page } = await signIn(browser, accounts.kasse)
const org = (await rest(page, 'organizations?select=id'))[0].id
const [account] = await restWrite(page, 'POST', 'ledger_accounts', { organization_id: org, name: 'E2E Fahrt-Konto', kind: 'bank' })
const [food] = await restWrite(page, 'POST', 'ledger_categories', { organization_id: org, name: 'E2E Essen' })
const [grant] = await restWrite(page, 'POST', 'ledger_categories', { organization_id: org, name: 'E2E Zuschuss-Kat' })
const [a] = await restWrite(page, 'POST', 'ledger_actions', { organization_id: org, name: 'E2E Fahrt A', budget_cents: 100_000, starts_on: '2026-11-10', ends_on: '2026-11-12' })
const [b] = await restWrite(page, 'POST', 'ledger_actions', { organization_id: org, name: 'E2E Fahrt B', starts_on: '2026-11-10' })
function book (dir, cents, text, splits) {
  return restWrite(page, 'POST', 'rpc/save_ledger_entry', {
    p: { organization_id: org, account_id: account.id, entry_date: '2026-11-11', direction: dir, amount_cents: cents, text, splits },
    book: true,
  })
}
await book('out', 9000, 'E2E Großeinkauf', [{ action_id: a.id, category_id: food.id, amount_cents: 6000 }, { action_id: b.id, category_id: food.id, amount_cents: 3000 }])
await book('in', 20_000, 'E2E Zuschuss Stadt', [{ action_id: a.id, category_id: grant.id, amount_cents: 20_000 }])

console.log('1. Sums in the list')
await page.goto(`${APP}/kassenbuch?tab=actions`)
await page.locator('tr', { hasText: 'E2E Fahrt A' }).waitFor()
const rowA = (await page.locator('tr', { hasText: 'E2E Fahrt A' }).innerText()).replace(/\s+/g, ' ')
check(/200,00 €/.test(rowA) && /60,00 €/.test(rowA) && /140,00 €/.test(rowA), 'income 200, expenses 60, balance 140', rowA)
check(/940,00 €/.test(rowA), 'budget left: 1.000 - 60', rowA)
const rowB = (await page.locator('tr', { hasText: 'E2E Fahrt B' }).innerText()).replace(/\s+/g, ' ')
check(/30,00 €/.test(rowB), 'the other split belongs to the other action', rowB)

console.log('2. Detail and settlement')
await page.locator('tr', { hasText: 'E2E Fahrt A' }).click()
const d = page.locator('[data-test=action-detail]')
await d.waitFor()
await d.getByText('E2E Essen').waitFor()
check(await d.getByText('E2E Zuschuss-Kat').count() === 1, 'the breakdown lists both categories')
await d.locator('[data-test=participants] input').fill('20')
await d.locator('[data-test=km] input').fill('100')
const text = (await d.locator('[data-test=settlement]').innerText()).replace(/\s+/g, ' ')
check(/30,00 €/.test(text) && /90,00 €/.test(text), 'mileage 100 km x 0,30 = 30, costs 60 + 30', text)
check((await d.locator('[data-test=per-head]').innerText()).includes('4,50'), 'costs per participant 90 / 20 = 4,50')
check((await d.locator('[data-test=recommended]').innerText()).includes('5,00'), 'recommended fee rounded up to 5,00')
await d.locator('[data-test=save-settlement]').click()
await page.waitForTimeout(800)
const [saved] = await rest(page, `ledger_actions?id=eq.${a.id}&select=participants,km,km_rate_cents`)
check(saved.participants === 20 && saved.km === 100 && saved.km_rate_cents === 30, 'participants, kilometres and rate are saved', JSON.stringify(saved))

console.log('3. The bookings of the action')
await d.getByRole('button', { name: 'Buchungen anzeigen' }).click()
await page.locator('tr', { hasText: 'E2E Zuschuss Stadt' }).waitFor()
check(await page.locator('tr', { hasText: 'E2E Großeinkauf' }).count() === 1, 'the split purchase is listed for the action')

await browser.close()
finish()
