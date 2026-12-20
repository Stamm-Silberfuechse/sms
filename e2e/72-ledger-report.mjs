// Kassenbuch, Kassenbericht (#315): the report of a year as PDF, Excel, CSV and as archive with receipts; the summary preview shows the figures. The auditor
// can read it, others have no access. Everything created is removed again by the cleanup (E2E…).
import fs from 'node:fs'
import { chromium } from 'playwright'
import { accounts, APP, check, finish, rest, restWrite, signIn } from './lib.mjs'

const PDF = Buffer.from('%PDF-1.4\n1 0 obj\n<<>>\nendobj\n')
const browser = await chromium.launch()
const { page } = await signIn(browser, accounts.kasse)
const org = (await rest(page, 'organizations?select=id'))[0].id
const year = new Date().getFullYear()
const [account] = await restWrite(page, 'POST', 'ledger_accounts', { organization_id: org, name: 'E2E Bericht-Konto', kind: 'bank', opening_cents: 100_000, opening_date: `${year}-01-01` })
const [cat] = await restWrite(page, 'POST', 'ledger_categories', { organization_id: org, name: 'E2E Bericht-Kat' })
function book (dir, cents, text, date) {
  return restWrite(page, 'POST', 'rpc/save_ledger_entry', {
    p: { organization_id: org, account_id: account.id, entry_date: date, direction: dir, amount_cents: cents, text, splits: [{ category_id: cat.id, amount_cents: cents }] },
    book: true,
  })
}
const out = await book('out', 6000, 'E2E Bericht Ausgabe', `${year}-01-20`)
await book('in', 20_000, 'E2E Bericht Einnahme', `${year}-01-25`)

console.log('1. The preview')
await page.goto(`${APP}/kassenbuch?tab=entries`)
await page.locator('tr', { hasText: 'E2E Bericht Ausgabe' }).locator('[data-test=receipts-btn]').click()
await page.locator('[data-test=receipts-dialog] [data-test=receipt-input]').setInputFiles({ name: 'beleg.pdf', mimeType: 'application/pdf', buffer: PDF })
await page.locator('[data-test="receipt-beleg.pdf"]').waitFor()
check((await rest(page, `ledger_receipts?entry_id=eq.${out.id}&select=id`)).length === 1, 'a receipt on the expense')
await page.keyboard.press('Escape')
await page.goto(`${APP}/kassenbuch?tab=report`)
await page.locator('[data-test=report-summary]').waitFor()
const text = (await page.locator('[data-test=report-summary]').innerText()).replace(/\s+/g, ' ')
check(/Einnahmen/.test(text) && /Endbestand/.test(text), 'the figures are shown', text.slice(0, 120))
check(await page.locator('[data-test=report-warnings]').count() === 1, 'and what is still open')

console.log('2. Downloads')
async function get (which) {
  const [dl] = await Promise.all([page.waitForEvent('download'), page.locator(`[data-test=${which}]`).click()])
  return { name: dl.suggestedFilename(), bytes: fs.readFileSync(await dl.path()) }
}
const pdf = await get('report-pdf')
check(pdf.name === `Kassenbericht_${year}.pdf` && pdf.bytes.subarray(0, 5).toString() === '%PDF-' && pdf.bytes.length > 3000, 'the report as PDF', `${pdf.name} ${pdf.bytes.length} bytes`)
const xlsx = await get('report-xlsx')
check(xlsx.name === `Kassenbericht_${year}.xlsx` && xlsx.bytes[0] === 0x50 && xlsx.bytes[1] === 0x4B, 'the report as Excel', xlsx.name)
const csv = await get('report-csv')
const csvText = csv.bytes.toString('utf8')
check(csvText.includes('E2E Bericht Ausgabe') && csvText.includes('60,00'), 'the bookings as CSV with German amounts')
const zip = await get('report-archive')
const names = zip.bytes.toString('latin1')
check(zip.name === `Kassenarchiv_${year}.zip` && names.includes(`Kassenbericht_${year}.pdf`) && names.includes(`Buchungsliste_${year}.csv`) && /Belege\/\d{4}-\d{4}_1_beleg\.pdf/.test(names), 'the archive with report, list and receipt')

console.log('3. Who may read it')
const auditor = await signIn(browser, accounts.pruefer)
await auditor.page.goto(`${APP}/kassenbuch?tab=report`)
await auditor.page.locator('[data-test=report-summary]').waitFor()
check(true, 'the auditor reads the report')
const other = await signIn(browser, accounts.fr)
const status = await other.page.evaluate(async ([org, year]) => {
  const key = Object.keys(localStorage).find(k => k.startsWith('oidc.user:'))
  const token = JSON.parse(localStorage.getItem(key)).access_token
  return (await fetch(`/api/ledger/report?org=${org}&year=${year}&format=pdf`, { headers: { authorization: `Bearer ${token}` } })).status
}, [org, year])
check(status === 403, 'others are refused', String(status))

await browser.close()
finish()
