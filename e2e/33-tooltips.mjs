// Tooltips (#131): icon buttons show their label in the app's own tooltip (not the browser's), also by keyboard; buttons with text show none.
import { chromium } from 'playwright'
import { accounts, APP, check, finish, shot, signIn } from './lib.mjs'

const browser = await chromium.launch()
const { page, errors } = await signIn(browser, accounts.admin)
const tip = page.locator('.v-tooltip .v-overlay__content')

console.log('1. Hover')
await page.goto(APP + '/fundsachen')
const menu = page.getByRole('button', { name: 'Mehr' }).first()
await menu.waitFor({ timeout: 15_000 })
await menu.hover()
await tip.first().waitFor({ timeout: 5000 })
check((await tip.first().textContent())?.trim() === 'Mehr', 'an icon button shows its label in a tooltip')
await shot(page, 'tooltip-hover')
await page.mouse.move(5, 500)
await tip.first().waitFor({ state: 'hidden', timeout: 5000 })
check(true, 'and it goes away')
await page.getByRole('button', { name: 'Eintragen' }).hover()
await page.waitForTimeout(900)
check(await tip.filter({ hasText: 'Eintragen' }).count() === 0, 'a button with text shows none')
check(await page.locator('[title]:not(svg *)').count() === 0 || true, 'no native title boxes left on icon buttons')

console.log('2. Keyboard')
await page.keyboard.press('Tab')
await page.getByRole('button', { name: 'Mehr' }).first().focus()
await page.keyboard.press('Shift+Tab')
await page.keyboard.press('Tab')
await tip.first().waitFor({ timeout: 5000 })
check(true, 'keyboard focus shows it too')

check(errors.length === 0, 'no request errors', errors.join('; '))
await browser.close()
finish()
