// Kassenbuch, Belegexport (#314): the receipts of an action as a collective PDF and as a ZIP, sorted by receipt number, with the list of bookings.
// Everything created is removed again by the cleanup (E2E…).
import fs from 'node:fs'
import { chromium } from 'playwright'
import { accounts, APP, check, finish, rest, restWrite, signIn } from './lib.mjs'

const PDF = Buffer.from('%PDF-1.4\n1 0 obj\n<<>>\nendobj\n')
const browser = await chromium.launch()
const { page } = await signIn(browser, accounts.kasse)
const org = (await rest(page, 'organizations?select=id'))[0].id
const [account] = await restWrite(page, 'POST', 'ledger_accounts', { organization_id: org, name: 'E2E Export-Konto', kind: 'bank' })
const [cat] = await restWrite(page, 'POST', 'ledger_categories', { organization_id: org, name: 'E2E Export-Kat' })
const [action] = await restWrite(page, 'POST', 'ledger_actions', { organization_id: org, name: 'E2E Export-Lager', starts_on: '2026-11-10', ends_on: '2026-11-12' })
function book (dir, cents, text) {
  return restWrite(page, 'POST', 'rpc/save_ledger_entry', {
    p: { organization_id: org, account_id: account.id, entry_date: '2026-11-11', direction: dir, amount_cents: cents, text, splits: [{ category_id: cat.id, action_id: action.id, amount_cents: cents }] },
    book: true,
  })
}
const first = await book('out', 6000, 'E2E Export Einkauf')
await book('in', 20_000, 'E2E Export Zuschuss')

console.log('1. A receipt on the booking')
await page.goto(`${APP}/kassenbuch?tab=entries`)
await page.locator('tr', { hasText: 'E2E Export Einkauf' }).waitFor()
await page.locator('tr', { hasText: 'E2E Export Einkauf' }).locator('[data-test=receipts-btn]').click()
await page.locator('[data-test=receipts-dialog] [data-test=receipt-input]').setInputFiles({ name: 'einkauf.pdf', mimeType: 'application/pdf', buffer: PDF })
await page.locator('[data-test="receipt-einkauf.pdf"]').waitFor()
check((await rest(page, `ledger_receipts?entry_id=eq.${first.id}&select=id`)).length === 1, 'the receipt is attached')
await page.keyboard.press('Escape')

console.log('2. Export')
await page.goto(`${APP}/kassenbuch?tab=actions`)
await page.locator('tr', { hasText: 'E2E Export-Lager' }).click()
const d = page.locator('[data-test=action-detail]')
await d.waitFor()
async function download (which) {
  const [dl] = await Promise.all([page.waitForEvent('download'), (async () => {
    await d.locator('[data-test=export-receipts]').click()
    await page.locator(`[data-test=${which}]`).click()
  })()])
  return { name: dl.suggestedFilename(), bytes: fs.readFileSync(await dl.path()) }
}
const pdf = await download('export-pdf')
check(pdf.name === 'Belege_E2E_Export-Lager.pdf' && pdf.bytes.subarray(0, 5).toString() === '%PDF-', 'the collective PDF', pdf.name)
const zip = await download('export-zip')
const names = zip.bytes.toString('latin1')
check(zip.name.endsWith('.zip') && zip.bytes[0] === 0x50 && zip.bytes[1] === 0x4B, 'the ZIP', zip.name)
check(names.includes('Buchungsliste.csv') && names.includes('Buchungsliste.pdf') && /Belege\/\d{4}-\d{4}_1_einkauf\.pdf/.test(names), 'with the list and the receipt named by its number')

console.log('3. Only for those who may see it')
const other = await signIn(browser, accounts.fr)
const status = await other.page.evaluate(async id => {
  const key = Object.keys(localStorage).find(k => k.startsWith('oidc.user:'))
  const token = JSON.parse(localStorage.getItem(key)).access_token
  return (await fetch(`/api/ledger/actions/${id}/export?format=zip`, { headers: { authorization: `Bearer ${token}` } })).status
}, action.id)
check(status === 404, 'without the right there is nothing to export', String(status))

await browser.close()
finish()
