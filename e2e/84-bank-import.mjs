// Kassenbuch, Kontoauszüge importieren (#18): a CAMT.053 file is read into the rows of an account, its closing balance is compared with the books, the
// same file a second time brings no duplicates, a row is linked to the matching booking, another becomes a draft; the auditor only reads.
// Everything created is removed again by the cleanup (E2E…).
import { chromium } from 'playwright'
import { accounts, APP, check, dialog, finish, rest, restWrite, shot, signIn } from './lib.mjs'

const CAMT = `<?xml version="1.0" encoding="UTF-8"?>
<Document xmlns="urn:iso:std:iso:20022:tech:xsd:camt.053.001.08"><BkToCstmrStmt><Stmt>
  <Bal><Tp><CdOrPrtry><Cd>CLBD</Cd></CdOrPrtry></Tp><Amt Ccy="EUR">1028.01</Amt><CdtDbtInd>CRDT</CdtDbtInd><Dt><Dt>2026-03-31</Dt></Dt></Bal>
  <Ntry><Amt Ccy="EUR">48.00</Amt><CdtDbtInd>CRDT</CdtDbtInd><Sts><Cd>BOOK</Cd></Sts><BookgDt><Dt>2026-03-02</Dt></BookgDt>
    <NtryDtls><TxDtls><RltdPties><Dbtr><Pty><Nm>E2E Erika Muster</Nm></Pty></Dbtr><DbtrAcct><Id><IBAN>DE89370400440532013000</IBAN></Id></DbtrAcct></RltdPties>
      <RmtInf><Ustrd>Beitrag 2026</Ustrd></RmtInf></TxDtls></NtryDtls></Ntry>
  <Ntry><Amt Ccy="EUR">19.99</Amt><CdtDbtInd>DBIT</CdtDbtInd><Sts><Cd>BOOK</Cd></Sts><BookgDt><Dt>2026-03-03</Dt></BookgDt>
    <NtryDtls><TxDtls><RltdPties><Cdtr><Nm>E2E Baumarkt GmbH</Nm></Cdtr></RltdPties><RmtInf><Ustrd>Material</Ustrd></RmtInf></TxDtls></NtryDtls></Ntry>
  <Ntry><Amt Ccy="EUR">5.00</Amt><CdtDbtInd>DBIT</CdtDbtInd><Sts><Cd>PDNG</Cd></Sts><BookgDt><Dt>2026-03-04</Dt></BookgDt></Ntry>
</Stmt></BkToCstmrStmt></Document>`

const browser = await chromium.launch()
const { page } = await signIn(browser, accounts.kasse)
const org = (await rest(page, 'organizations?select=id'))[0].id
const [account] = await restWrite(page, 'POST', 'ledger_accounts', { organization_id: org, name: 'E2E Bankimport-Konto', kind: 'bank', opening_cents: 100_000, opening_date: '2026-01-01' })
const [cat] = await restWrite(page, 'POST', 'ledger_categories', { organization_id: org, name: 'E2E Bankimport-Kat' })
await restWrite(page, 'POST', 'rpc/save_ledger_entry', {
  p: { organization_id: org, account_id: account.id, entry_date: '2026-03-01', direction: 'out', amount_cents: 1999, text: 'E2E Material Baumarkt', splits: [{ category_id: cat.id, amount_cents: 1999 }] },
  book: true,
})

async function importFile () {
  await page.locator('[data-test=bank-import]').click()
  const d = dialog(page)
  await d.locator('[data-test=bank-import-account]').click()
  await page.locator('.v-overlay--active .v-list-item', { hasText: 'E2E Bankimport-Konto' }).click()
  await d.locator('[data-test=bank-import-file] input[type=file]').setInputFiles({ name: 'e2e-auszug.xml', mimeType: 'text/xml', buffer: Buffer.from(CAMT) })
  await d.getByRole('button', { name: 'Importieren' }).click()
  const toast = page.locator('.v-snackbar', { hasText: 'Umsätze gelesen' }).last()
  await toast.waitFor()
  return (await toast.innerText()).replace(/\s+/g, ' ')
}

console.log('1. Import')
await page.goto(`${APP}/kassenbuch?tab=bank`)
const first = await importFile()
check(/2 Umsätze gelesen, 2 neu/.test(first), 'the booked rows are read, the pending one is not', first)
check(/Kontostand laut Bank 1\.028,01 €, laut Kassenbuch 980,01 €/.test(first), 'the closing balance of the file is compared with the books', first)
const lines = await rest(page, `ledger_bank_lines?account_id=eq.${account.id}&select=iban,iban_hint,direction,amount_cents&order=booking_date`)
check(lines.length === 2 && lines[0].iban.startsWith('enc:') && lines[0].iban_hint === '3000', 'the IBAN is stored encrypted, only its end is readable', JSON.stringify(lines.map(l => l.iban_hint)))

console.log('2. The same file again')
await page.locator('.v-snackbar button').last().click().catch(() => {})
const second = await importFile()
check(/2 Umsätze gelesen, 0 neu; 2 waren schon importiert/.test(second), 'no duplicates', second)

console.log('3. Open point, link, draft')
await page.goto(`${APP}/kassenbuch`)
await page.locator('[data-test=open-bank_lines_open]').waitFor()
check(true, 'the dashboard has a card for open imported rows')
await page.goto(`${APP}/kassenbuch?tab=bank`)
const shop = page.locator('[data-test=bank-lines] tr', { hasText: 'E2E Baumarkt GmbH' })
await shop.locator('[data-test=bank-link]', { hasText: 'E2E Material Baumarkt' }).click()
await page.locator('.v-snackbar', { hasText: 'Verknüpft' }).waitFor()
await shop.waitFor({ state: 'detached', timeout: 10_000 }).catch(() => {})
check(await shop.count() === 0, 'a row linked to a booking is no longer open')
await shot(page, 'bank-import')
const erika = page.locator('[data-test=bank-lines] tr', { hasText: 'E2E Erika Muster' })
await erika.locator('[data-test=bank-draft]').click()
const d = dialog(page)
await d.locator('[data-test=bank-draft-category]').click()
await page.locator('.v-overlay--active .v-list-item', { hasText: 'E2E Bankimport-Kat' }).click()
await d.getByRole('button', { name: 'Entwurf anlegen' }).click()
await page.locator('.v-snackbar', { hasText: 'Entwurf angelegt' }).waitFor()
const [draft] = await rest(page, `ledger_entries?account_id=eq.${account.id}&status=eq.draft&select=text,amount_cents,direction,entry_date`)
check(draft?.text === 'E2E Erika Muster: Beitrag 2026' && draft.amount_cents === 4800 && draft.direction === 'in' && draft.entry_date === '2026-03-02',
  'the draft carries text, amount, direction and date of the row', JSON.stringify(draft))
await erika.getByText('Entwurf', { exact: true }).waitFor()
check(true, 'the row shows its draft while it is not booked')

console.log('4. The auditor')
const auditor = await signIn(browser, accounts.pruefer)
await auditor.page.goto(`${APP}/kassenbuch?tab=bank`)
await auditor.page.locator('[data-test=bank-lines] tr', { hasText: 'E2E Erika Muster' }).waitFor()
check(await auditor.page.locator('[data-test=bank-import]').count() === 0, 'no import for the auditor')
check(await auditor.page.locator('[data-test=bank-draft]').count() === 0, 'and no drafts')

await browser.close()
finish()
