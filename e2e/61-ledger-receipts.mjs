// Kassenbuch, Belege (#304): a PDF is attached to a draft and a booked entry, viewed, deleted from the draft only; a text file is refused; the auditor
// sees the receipts but can not add. Everything created is removed again by the cleanup (names start with E2E, the files go with it).
import { chromium } from 'playwright'
import { accounts, APP, check, finish, rest, restWrite, signIn } from './lib.mjs'

const PDF = Buffer.from('%PDF-1.4\n1 0 obj\n<<>>\nendobj\n')
const browser = await chromium.launch()
const { page } = await signIn(browser, accounts.kasse)
const org = (await rest(page, 'organizations?select=id'))[0].id
const [account] = await restWrite(page, 'POST', 'ledger_accounts', { organization_id: org, name: 'E2E Beleg-Konto', kind: 'bank' })
const [category] = await restWrite(page, 'POST', 'ledger_categories', { organization_id: org, name: 'E2E Beleg-Kategorie' })
function entry (text, book) {
  return restWrite(page, 'POST', 'rpc/save_ledger_entry', {
    p: { organization_id: org, account_id: account.id, entry_date: '2026-06-01', direction: 'out', amount_cents: 1500, text, splits: [{ category_id: category.id, amount_cents: 1500 }] },
    book,
  })
}
await entry('E2E Beleg Entwurf', false)
await entry('E2E Beleg Gebucht', true)

console.log('1. A receipt on a draft')
await page.goto(`${APP}/kassenbuch?tab=entries`)
let row = page.locator('tr', { hasText: 'E2E Beleg Entwurf' })
await row.locator('[data-test=receipts-btn]').click()
let d = page.locator('[data-test=receipts-dialog]')
await d.locator('[data-test=receipt-input]').setInputFiles({ name: 'rechnung.pdf', mimeType: 'application/pdf', buffer: PDF })
await d.locator('[data-test="receipt-rechnung.pdf"]').waitFor()
check(true, 'the PDF is listed after the upload')
const [rec] = await rest(page, 'ledger_receipts?name=eq.rechnung.pdf&select=size,mime_type,retain_until')
check(rec?.mime_type === 'application/pdf' && rec.size === PDF.length && rec.retain_until === '2036-12-31', 'size, type and the ten years are stored', JSON.stringify(rec))
check(await d.getByRole('button', { name: 'Beleg löschen' }).count() === 1, 'a draft receipt can be deleted')

await d.locator('[data-test=receipt-input]').setInputFiles({ name: 'virus.pdf', mimeType: 'application/pdf', buffer: Buffer.from('<script>alert(1)</script>') })
await page.getByText('Erlaubt sind PDF-Dateien und Bilder').waitFor()
check(await d.locator('[data-test^="receipt-virus"]').count() === 0, 'a file that is no PDF or image is refused')

await d.getByRole('button', { name: 'Beleg löschen' }).click()
await page.getByRole('button', { name: 'Löschen', exact: true }).click()
await d.locator('[data-test="receipt-rechnung.pdf"]').waitFor({ state: 'detached' })
check(true, 'and removed')
await d.getByRole('button', { name: 'Schließen' }).click()

console.log('2. A receipt on a booked entry stays')
row = page.locator('tr', { hasText: 'E2E Beleg Gebucht' })
await row.locator('[data-test=receipts-btn]').click()
d = page.locator('[data-test=receipts-dialog]')
await d.locator('[data-test=receipt-input]').setInputFiles({ name: 'quittung.pdf', mimeType: 'application/pdf', buffer: PDF })
await d.locator('[data-test="receipt-quittung.pdf"]').waitFor()
check(await d.getByRole('button', { name: 'Beleg löschen' }).count() === 0, 'no delete button on a booked entry')
await d.getByRole('button', { name: 'Schließen' }).click()
check((await rest(page, 'ledger_receipts?name=eq.quittung.pdf&select=id')).length === 1, 'the receipt is kept')

console.log('3. The auditor sees but does not add')
const auditor = await signIn(browser, accounts.pruefer)
await auditor.page.goto(`${APP}/kassenbuch?tab=entries`)
await auditor.page.locator('tr', { hasText: 'E2E Beleg Gebucht' }).locator('[data-test=receipts-btn]').click()
const ad = auditor.page.locator('[data-test=receipts-dialog]')
await ad.locator('[data-test="receipt-quittung.pdf"]').waitFor()
check(await ad.locator('[data-test=receipt-pick]').count() === 0, 'no upload button')
const bytes = await auditor.page.evaluate(async id => {
  const key = Object.keys(localStorage).find(k => k.startsWith('oidc.user:'))
  const token = JSON.parse(localStorage.getItem(key)).access_token
  const res = await fetch(`/api/ledger/receipts/${id}`, { headers: { authorization: `Bearer ${token}` } })
  return res.ok ? (await res.text()).slice(0, 5) : res.status
}, (await rest(auditor.page, 'ledger_receipts?name=eq.quittung.pdf&select=id'))[0].id)
check(bytes === '%PDF-', 'the auditor reads the decrypted file', String(bytes))

await browser.close()
finish()
