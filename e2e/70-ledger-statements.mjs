// Kassenbuch, Kontoauszüge (#313): a statement is stored (encrypted) for an account and period, its closing balance is compared with the books, it is marked as
// reviewed and can not be deleted any more; the auditor reads but does not review. Everything created is removed again by the cleanup (E2E…).
import { chromium } from 'playwright'
import { accounts, APP, check, finish, rest, restWrite, signIn } from './lib.mjs'

const PDF = Buffer.from('%PDF-1.4\n1 0 obj\n<<>>\nendobj\n').toString('base64')
const browser = await chromium.launch()
const { page } = await signIn(browser, accounts.kasse)
const org = (await rest(page, 'organizations?select=id'))[0].id
const [account] = await restWrite(page, 'POST', 'ledger_accounts', { organization_id: org, name: 'E2E Auszug-Konto', kind: 'bank', opening_cents: 100_000, opening_date: '2026-01-01' })
const [cat] = await restWrite(page, 'POST', 'ledger_categories', { organization_id: org, name: 'E2E Auszug-Kat' })
await restWrite(page, 'POST', 'rpc/save_ledger_entry', {
  p: { organization_id: org, account_id: account.id, entry_date: '2026-02-10', direction: 'out', amount_cents: 2500, text: 'E2E Auszug-Ausgabe', splits: [{ category_id: cat.id, amount_cents: 2500 }] },
  book: true,
})

console.log('1. Upload')
await page.goto(`${APP}/kassenbuch?tab=statements`)
const status = await page.evaluate(async ([org, account, b64]) => {
  const key = Object.keys(localStorage).find(k => k.startsWith('oidc.user:'))
  const token = JSON.parse(localStorage.getItem(key)).access_token
  const bytes = Uint8Array.from(atob(b64), c => c.codePointAt(0))
  const res = await fetch(`/api/ledger/statements?org=${org}&account=${account}&from=2026-02-01&to=2026-02-28&closing=97500&name=E2E%20Februar`, {
    method: 'POST', headers: { 'authorization': `Bearer ${token}`, 'content-type': 'application/pdf' }, body: bytes,
  })
  return res.status
}, [org, account.id, PDF])
check(status === 201, 'the statement is uploaded', String(status))
await page.reload()
const row = page.locator('tr', { hasText: 'E2E Auszug-Konto' })
await row.waitFor()
const text = (await row.innerText()).replace(/\s+/g, ' ')
check(/975,00 €/.test(text) && /0,00 €/.test(text) && /nicht geprüft/.test(text), 'closing balance 975 equals the book balance: no difference', text)
const [stored] = await rest(page, `ledger_statements?account_id=eq.${account.id}&select=retain_until,size`)
check(stored.retain_until === '2036-12-31', 'kept until the end of 2036', stored.retain_until)

console.log('2. Open point and review')
await page.goto(`${APP}/kassenbuch`)
await page.locator('[data-test=open-statements_unreconciled]').waitFor()
check((await page.locator('[data-test=open-statements_unreconciled]').innerText()).match(/^\d+/) !== null, 'the dashboard has a card for unreviewed statements')
await page.goto(`${APP}/kassenbuch?tab=statements`)
await row.locator('[data-test=review-statement]').click()
await page.getByRole('button', { name: 'Geprüft', exact: true }).click()
await row.getByText(/geprüft \d/).waitFor()
check(await row.getByRole('button', { name: 'Kontoauszug löschen' }).count() === 0, 'a reviewed statement has no delete button')
let refused = false
try {
  await restWrite(page, 'DELETE', `ledger_statements?account_id=eq.${account.id}`)
} catch {
  refused = true
}
check(refused, 'and the database refuses deleting it')

console.log('3. The auditor')
const auditor = await signIn(browser, accounts.pruefer)
await auditor.page.goto(`${APP}/kassenbuch?tab=statements`)
await auditor.page.locator('tr', { hasText: 'E2E Auszug-Konto' }).waitFor()
check(await auditor.page.locator('[data-test=upload-statement]').count() === 0, 'no upload for the auditor')
check(await auditor.page.getByRole('button', { name: 'Prüfung zurücknehmen' }).count() === 0, 'and no way to undo the review')

await browser.close()
finish()
