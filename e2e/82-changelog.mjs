// The page of changes (#62): it has its title (on the page and in the browser tab), every version a headline, and the issue numbers
// link to the right repository: before the move on 2026-12-20 to the archive, since then to the public repository.
import { chromium } from 'playwright'
import { accounts, APP, check, finish, shot, signIn } from './lib.mjs'

const browser = await chromium.launch()
const { page } = await signIn(browser, accounts.stafue, { width: 1300, height: 900 })
await page.goto(`${APP}/aenderungen`)
await page.locator('h1', { hasText: 'Änderungen' }).waitFor({ timeout: 15_000 })
check(true, 'the page shows its title')
check((await page.title()).startsWith('Änderungen'), 'and the browser tab too', await page.title())

const old = page.locator('.v-card', { hasText: 'Unterschriften, Dateien' }).first()
const oldLinks = await old.locator('a').evaluateAll(as => as.map(a => a.href))
check(oldLinks.length > 0 && oldLinks.every(h => h.includes('/sms-archiv/issues/')), 'numbers of an old version link to the archive', oldLinks[0])
const recent = page.locator('.v-card', { hasText: 'Kassenbuch übersichtlicher' }).first()
const newLinks = await recent.locator('a').evaluateAll(as => as.map(a => a.href))
check(newLinks.length > 0 && newLinks.every(h => /\/Stamm-Silberfuechse\/sms\/issues\/\d+$/.test(h)), 'numbers since the move link to the public repository', newLinks[0])
await shot(page, 'changelog')

await browser.close()
finish()
