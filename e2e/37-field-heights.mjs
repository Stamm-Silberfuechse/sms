// Fields in one row keep their own height when a neighbor has a hint or error text below it (#162).
import { chromium } from 'playwright'
import { accounts, APP, check, dialog, finish, signIn } from './lib.mjs'

const browser = await chromium.launch()
const { page, errors } = await signIn(browser, accounts.stafue)

console.log('1. Edit a group: "Art" next to "Eigene Farbe" (with its hint)')
await page.goto(APP + '/gruppen')
await page.getByRole('button', { name: 'Gruppe bearbeiten' }).first().click()
const d = dialog(page)
await d.getByText('Leer: Farbe der Art').waitFor({ timeout: 10_000 })
const heights = await d.locator('.v-field').evaluateAll(f => f.map(x => Math.round(x.getBoundingClientRect().height)))
check(heights.length >= 3 && new Set(heights).size === 1, 'all fields are equally high', heights.join(', '))
await page.keyboard.press('Escape')

console.log('2. Fields of the main dialogs are the same height as a plain text field')
const targets = [
  ['/kalender', 'Neuer Termin'],
  ['/fundsachen', 'Eintragen'],
]
for (const [path, button] of targets) {
  await page.goto(APP + path)
  await page.getByRole('button', { name: button }).first().click()
  const dlg = dialog(page)
  await page.waitForTimeout(800)
  const h = await dlg.locator('.v-field:not(.v-textarea .v-field)').evaluateAll(f => f.filter(x => x.getBoundingClientRect().height > 0).map(x => Math.round(x.getBoundingClientRect().height)))
  check(h.length > 0 && new Set(h).size === 1, `${button}: single-line fields are equally high`, [...new Set(h)].join(', '))
  await page.keyboard.press('Escape')
}

check(errors.length === 0, 'no request errors', errors.join('; '))
await page.context().close()
await browser.close()
finish()
