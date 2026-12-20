// Kassenbuch (#306): filters and export of the bookings, balance and history of an account, a cash count with signature that can not be changed.
// Everything created is removed again by the cleanup (names start with E2E).
import { chromium } from 'playwright'
import { accounts, APP, check, dialog, finish, rest, restWrite, signIn } from './lib.mjs'

const browser = await chromium.launch()
const { page } = await signIn(browser, accounts.kasse)
const org = (await rest(page, 'organizations?select=id'))[0].id
const [giro] = await restWrite(page, 'POST', 'ledger_accounts', { organization_id: org, name: 'E2E Saldo-Giro', kind: 'bank', opening_cents: 100_000, opening_date: '2026-01-01' })
const [bar] = await restWrite(page, 'POST', 'ledger_accounts', { organization_id: org, name: 'E2E Saldo-Bar', kind: 'bar', opening_cents: 5000, opening_date: '2026-01-01' })
const [cat] = await restWrite(page, 'POST', 'ledger_categories', { organization_id: org, name: 'E2E Saldo-Kategorie' })
function book (account, date, dir, cents, text) {
  return restWrite(page, 'POST', 'rpc/save_ledger_entry', {
    p: { organization_id: org, account_id: account.id, entry_date: date, direction: dir, amount_cents: cents, text, splits: [{ category_id: cat.id, amount_cents: cents }] },
    book: true,
  })
}
await book(giro, '2026-11-10', 'out', 2500, 'E2E Material')
await book(giro, '2026-11-12', 'in', 10_000, 'E2E Zuschuss')
await book(bar, '2026-11-14', 'out', 1200, 'E2E Einkauf')

console.log('1. Filters')
await page.goto(`${APP}/kassenbuch?tab=entries`)
await page.locator('tr', { hasText: 'E2E Zuschuss' }).waitFor()
await page.locator('[data-test=filter-toggle]').click()
const panel = page.locator('[data-test=filter-panel]')
await panel.getByLabel('Betrag ab (€)').fill('50')
await page.locator('tr', { hasText: 'E2E Material' }).waitFor({ state: 'detached' })
check(await page.locator('tr', { hasText: 'E2E Zuschuss' }).count() === 1, 'the amount filter keeps the 100 euro booking and hides the smaller ones')
await panel.getByRole('button', { name: 'Filter zurücksetzen' }).click()
await page.locator('tr', { hasText: 'E2E Material' }).waitFor()
await panel.getByText('Ohne Beleg', { exact: true }).click()
check(await page.locator('tr', { hasText: 'E2E Einkauf' }).count() === 1, 'all test bookings have no receipt')
await panel.getByText('Mit Beleg', { exact: true }).click()
await page.locator('tr', { hasText: 'E2E Einkauf' }).waitFor({ state: 'detached' })
check(true, 'and none with a receipt')
await panel.getByText('Beleg egal', { exact: true }).click()

const [download] = await Promise.all([page.waitForEvent('download'), (async () => {
  await page.locator('[data-test=export-menu]').click()
  await page.locator('[data-test=export-csv]').click()
})()])
const csv = await (await import('node:fs')).promises.readFile(await download.path(), 'utf8')
check(csv.includes('E2E Zuschuss') && csv.includes('100,00'), 'the CSV export has the bookings with German amounts', csv.split('\n', 1)[0])

console.log('2. Balance and history')
await page.goto(`${APP}/kassenbuch?tab=accounts`)
const row = page.locator('tr', { hasText: 'E2E Saldo-Giro' })
await row.locator('[data-test=balance]').waitFor()
const balance = await row.locator('[data-test=balance]').innerText()
check(/1\.075,00/.test(balance), 'balance = 1.000 - 25 + 100', balance)
await row.getByRole('button', { name: 'Verlauf des Kontostands' }).click()
await page.locator('[data-test=history-dialog]').getByRole('cell', { name: 'Januar 2026' }).waitFor()
check(true, 'the history lists the months from the opening day')
await page.locator('[data-test=history-dialog]').getByRole('button', { name: 'Schließen' }).click()

console.log('3. Cash count')
await page.goto(`${APP}/kassenbuch?tab=counts`)
await page.locator('[data-test=new-count]').click()
const d = dialog(page)
await d.locator('[data-test=count-account]').click()
await page.getByRole('listbox', { name: 'Barkasse' }).getByRole('option', { name: 'E2E Saldo-Bar' }).click()
await d.locator('[data-test=denom-1000] input').fill('3')
await d.locator('[data-test=denom-500] input').fill('1')
await d.locator('[data-test=denom-100] input').fill('3')
await page.waitForTimeout(800)
const sums = await d.locator('[data-test=count-sums]').innerText()
check(/38,00/.test(sums) && /Differenz\s*0,00/.test(sums.replace(/\n/g, ' ').replace(/\s+/g, ' ').replace('Differenz ', 'Differenz')), 'target 38,00 equals the counted 38,00', sums.replace(/\n/g, ' '))
const box = await d.locator('[data-test=signature-pad]').boundingBox()
await page.mouse.move(box.x + 20, box.y + 20)
await page.mouse.down()
for (let i = 0; i < 30; i++) {
  await page.mouse.move(box.x + 20 + i * 4, box.y + 20 + (i % 5) * 6)
}
await page.mouse.up()
await d.getByRole('button', { name: 'Protokoll speichern' }).click()
await d.waitFor({ state: 'hidden' })
const [count] = await rest(page, `ledger_cash_counts?account_id=eq.${bar.id}&select=target_cents,actual_cents,difference_cents,signature`)
check(count?.target_cents === 3800 && count.actual_cents === 3800 && count.difference_cents === 0 && count.signature.startsWith('data:image/png'), 'protocol stored with signature', JSON.stringify({ ...count, signature: '…' }))
let refused = false
try {
  await restWrite(page, 'PATCH', `ledger_cash_counts?account_id=eq.${bar.id}`, { actual_cents: 1 })
} catch {
  refused = true
}
check(refused, 'the protocol can not be changed')

await browser.close()
finish()
