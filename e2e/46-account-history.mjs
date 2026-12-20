// "Mein Verlauf" lives under Mein Konto (#207): an own tab, one person per tab when a login manages several.
import { chromium } from 'playwright'
import { accounts, APP, check, finish, shot, signIn } from './lib.mjs'

const browser = await chromium.launch()

console.log('1. A parent sees the family history under Mein Konto')
const { page, errors } = await signIn(browser, accounts.parent, { width: 390, height: 844 })
await page.goto(APP + '/konto')
await page.locator('[data-test=account-tabs]').waitFor({ timeout: 15_000 })
check(await page.locator('[data-test=tab-history]').textContent().then(t => t.includes('Verlauf der Familie')), 'the tab speaks of the family')
await page.locator('[data-test=tab-history]').click()
await page.waitForURL(/\/konto\/verlauf/)
const persons = await page.locator('.v-tabs:not([data-test=account-tabs]) .v-tab').count()
check(persons >= 2, 'one tab per person', String(persons))
await shot(page, 'account-history-family')
check(!(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1)), 'fits a phone')
await page.goto(APP + '/verlauf')
await page.waitForURL(/\/konto\/verlauf/)
check(true, 'the old address leads there')
await page.goto(APP + '/konto')
await page.locator('[data-test=mode-self]').click()
await page.locator('[data-test=tab-history]').click()
await page.waitForTimeout(500)
check(await page.locator('[data-test=tab-history]').textContent().then(t => t.includes('Mein Verlauf')), 'for myself it is "Mein Verlauf"')
check(await page.locator('.v-tabs:not([data-test=account-tabs]) .v-tab').count() === 0, 'and has no person tabs')
await page.context().close()

check(errors.length === 0, 'no request errors', errors.join('; '))
await browser.close()
finish()
