// Mails: tabs in the standard style with their own addresses, a table with search on a computer, the list on a phone (#217).
import { chromium } from 'playwright'
import { accounts, APP, check, finish, signIn } from './lib.mjs'

const browser = await chromium.launch()
const { page, errors } = await signIn(browser, accounts.admin, { width: 1280, height: 900 })
await page.goto(APP + '/mails')
const rows = page.locator('[data-test=mail-table] tbody tr:has(a)')
await rows.first().waitFor({ timeout: 15_000 })
const open = await rows.count()
check(open >= 1, 'the work in progress is a table', String(open))
const tabsBox = await page.locator('[data-test=mail-tabs]').boundingBox()
const cardBox = await page.locator('.v-card').first().boundingBox()
check(tabsBox.y + tabsBox.height <= cardBox.y + 2, 'the tabs sit above the card')

await page.locator('[data-test=mail-search] input').fill('gibtesnicht')
await page.waitForTimeout(400)
check((await page.locator('[data-test=mail-table]').innerText()).includes('Keine Mails passen zur Suche'), 'the search says when nothing fits')
await page.locator('[data-test=mail-search] input').fill('')

await page.locator('[data-test=tab-sent]').click()
await page.waitForURL(/\/mails\/versendet/)
check(true, 'Versendet has its own address')
await page.locator('[data-test=tab-archived]').click()
await page.waitForURL(/\/mails\/archiv/)
check(true, 'Archiv has its own address')
await page.goto(APP + '/mails')
await rows.first().click()
await page.waitForURL(/\/mails\/[0-9a-f-]{36}/)
check(true, 'a row opens the mail')

await page.setViewportSize({ width: 390, height: 844 })
await page.goto(APP + '/mails')
await page.locator('.v-list-item').first().waitFor({ timeout: 15_000 })
check(await page.locator('[data-test=mail-table]').count() === 0, 'a phone keeps the list')
check(!(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1)), 'fits a phone')
check(errors.length === 0, 'no request errors', errors.join('; '))
await browser.close()
finish()
