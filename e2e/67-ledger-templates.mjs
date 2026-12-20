// Kassenbuch, Vorlagen (#310): a due template shows on the dashboard, creates drafts (never bookings) and moves on; a template can be created in the
// dialog; the auditor only reads. Everything created is removed again by the cleanup (E2E…).
import { chromium } from 'playwright'
import { accounts, APP, check, dialog, finish, rest, restWrite, signIn } from './lib.mjs'

const browser = await chromium.launch()
const { page } = await signIn(browser, accounts.kasse)
const org = (await rest(page, 'organizations?select=id'))[0].id
const [account] = await restWrite(page, 'POST', 'ledger_accounts', { organization_id: org, name: 'E2E Vorlagen-Konto', kind: 'bank' })
const [cat] = await restWrite(page, 'POST', 'ledger_categories', { organization_id: org, name: 'E2E Vorlagen-Kat' })
const daysAgo = n => new Date(Date.now() - n * 86_400_000).toISOString().slice(0, 10)
const [tpl] = await restWrite(page, 'POST', 'ledger_templates', {
  organization_id: org, name: 'E2E Versicherung', account_id: account.id, direction: 'out', amount_cents: 12_000, text: 'E2E Haftpflicht', category_id: cat.id,
  period: 'monthly', anchor_day: 1, next_due: daysAgo(40),
})

console.log('1. A due template on the dashboard')
await page.goto(`${APP}/kassenbuch`)
await page.locator('[data-test=open-templates_due]').waitFor()
check(true, 'the dashboard has a card for due templates')
await page.locator('[data-test=show-templates_due]').click()
await page.locator('tr', { hasText: 'E2E Versicherung' }).waitFor()

console.log('2. Drafts, not bookings')
await page.locator('[data-test=generate-drafts]').click()
await page.locator('tr', { hasText: 'E2E Haftpflicht' }).first().waitFor()
const made = await rest(page, `ledger_entries?text=eq.E2E%20Haftpflicht&select=status,amount_cents,ledger_splits(category_id)`)
check(made.length > 0 && made.every(e => e.status === 'draft' && e.amount_cents === 12_000 && e.ledger_splits[0].category_id === cat.id), 'drafts with the amount and the assignment', `${made.length} drafts`)
const [after] = await rest(page, `ledger_templates?id=eq.${tpl.id}&select=next_due`)
check(after.next_due > daysAgo(0), 'the template moved on to a future date', after.next_due)

console.log('3. A template in the dialog')
await page.goto(`${APP}/kassenbuch?tab=templates`)
await page.locator('[data-test=new-template]').click()
const d = dialog(page)
await d.locator('[data-test=template-name] input').fill('E2E Miete')
await d.locator('[data-test=template-account]').click()
await page.getByRole('listbox', { name: 'Konto' }).getByRole('option', { name: 'E2E Vorlagen-Konto', exact: true }).click()
await d.locator('[data-test=template-amount] input').fill('80')
await d.locator('[data-test=template-text] input').fill('E2E Heimmiete')
await d.locator('[data-test=template-category]').click()
await page.getByRole('listbox', { name: 'Kategorie' }).getByRole('option', { name: 'E2E Vorlagen-Kat', exact: true }).click()
await d.getByRole('button', { name: 'Speichern' }).click()
await d.waitFor({ state: 'hidden' })
await page.locator('tr', { hasText: 'E2E Miete' }).waitFor()
const [miete] = await rest(page, 'ledger_templates?name=eq.E2E%20Miete&select=amount_cents,period,anchor_day')
check(miete?.amount_cents === 8000 && miete.period === 'monthly', 'the template is stored with its amount in cents', JSON.stringify(miete))

console.log('4. The auditor only reads')
const auditor = await signIn(browser, accounts.pruefer)
await auditor.page.goto(`${APP}/kassenbuch?tab=templates`)
await auditor.page.locator('tr', { hasText: 'E2E Versicherung' }).waitFor()
check(await auditor.page.locator('[data-test=new-template]').count() === 0, 'no button for a template')
check(await auditor.page.locator('[data-test=generate-drafts]').count() === 0, 'and none to generate drafts')

await browser.close()
finish()
