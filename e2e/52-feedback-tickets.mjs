// Feedback tickets (#268): the Fab button on any page opens the form, the ticket keeps the page's link, and the developer table shows it
// and changes its status. Everything created is removed again.
import { chromium } from 'playwright'
import { accounts, APP, check, finish, rest, restWrite, signIn } from './lib.mjs'

const browser = await chromium.launch()
const TEXT = 'e2e Feedback: Der Knopf sitzt schief'
const created = []

const { page } = await signIn(browser, accounts.admin)

console.log('1. A ticket from the calendar page')
await page.goto(`${APP}/kalender`)
await page.locator('[data-test=app-menu]').click()
await page.locator('[data-test=menu-feedback]').click()
const d = page.locator('[data-test=feedback-dialog]')
await d.waitFor()
await d.getByRole('button', { name: 'Wunsch' }).click()
await d.locator('[data-test=feedback-message] textarea').first().fill(TEXT)
await d.locator('[data-test=feedback-send]').click()
await d.waitFor({ state: 'hidden' })
const [row] = await rest(page, `tickets?message=eq.${encodeURIComponent(TEXT)}&select=id,kind,page_url,reporter_name,status`)
created.push(row.id)
check(row.kind === 'wunsch', 'the kind is stored')
check(row.page_url.endsWith('/kalender'), 'the link of the page is stored', row.page_url)
check(row.reporter_name !== '', 'the name of the reporter is stored')

console.log('2. The table')
await page.goto(`${APP}/verwaltung/tickets`)
const tr = page.locator('[data-test=ticket-table] tr', { hasText: TEXT })
await tr.waitFor()
check(await tr.getByRole('link', { name: '/kalender' }).count() === 1, 'the row links to the page')
await tr.getByRole('button', { name: 'Ticket bearbeiten' }).click()
const edit = page.locator('[data-test=ticket-dialog]')
await edit.locator('[data-test=ticket-status]').click()
await page.getByRole('option', { name: 'In Arbeit' }).click()
await edit.locator('[data-test=ticket-answer] textarea').first().fill('Danke, ist behoben')
await edit.locator('[data-test=ticket-note] textarea').first().fill('wird angeschaut')
check(await edit.locator('[data-test=ticket-save-notify]').isDisabled(), 'the own ticket can not be notified about')
await edit.locator('[data-test=ticket-save]').click()
await edit.waitFor({ state: 'hidden' })
const [after] = await rest(page, `tickets?id=eq.${row.id}&select=status,note,answer,answered_at`)
check(after.status === 'in_arbeit' && after.note === 'wird angeschaut', 'status and note are saved')
check(after.answer === 'Danke, ist behoben' && after.answered_at !== null, 'the answer is saved with its time')

console.log('3. The reporter reads the answer in Mein Konto')
await page.goto(`${APP}/konto`)
await page.locator('[data-test=my-tickets]').waitFor({ timeout: 10_000 })
check(await page.locator('[data-test=my-tickets]').getByText('Danke, ist behoben').count() === 1, 'Mein Feedback shows the answer')

for (const id of created) {
  await restWrite(page, 'DELETE', `tickets?id=eq.${id}`)
}
await browser.close()
finish()
