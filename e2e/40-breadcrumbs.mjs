// Breadcrumbs above the page title on a wide screen (#192).
import { chromium } from 'playwright'
import { accounts, APP, check, finish, shot, signIn } from './lib.mjs'

const browser = await chromium.launch()
const { page } = await signIn(browser, accounts.stafue, { width: 1400, height: 900 })

await page.goto(APP + '/kalender')
await page.locator('[data-test=breadcrumbs]').waitFor({ timeout: 15_000 })
check(await page.locator('[data-test=breadcrumbs] a [aria-label=Start]').count() === 1, 'calendar: crumbs start with the house icon')
check((await page.locator('[data-test=breadcrumbs]').innerText()).replace(/\s+/g, ' ').trim() === 'Kalender', 'the house has no text and the separator is an icon')
check(await page.locator('[data-test=breadcrumbs] .mdi-chevron-right').count() >= 1, 'the separator is a chevron')

await page.goto(APP + '/mitglieder/haushalte')
await page.locator('[data-test=breadcrumbs]').waitFor({ timeout: 15_000 })
check(await page.locator('[data-test=breadcrumbs] a', { hasText: 'Mitglieder' }).count() === 1, 'households: "Mitglieder" is a link above the title')
const crumbBox = await page.locator('[data-test=breadcrumbs]').boundingBox()
const titleBox = await page.locator('h1').first().boundingBox()
check(crumbBox.y + crumbBox.height <= titleBox.y + 2, 'the crumbs sit above the title')
await shot(page, 'breadcrumbs')

// a page two levels down: Kalender › Termin
await page.goto(APP + '/kalender')
await page.locator('a[href^="/termine/"]').first().click()
await page.locator('[data-test=breadcrumbs]').waitFor({ timeout: 15_000 })
const crumbs = (await page.locator('[data-test=breadcrumbs]').innerText()).replace(/\s+/g, ' ')
check(crumbs.includes('Kalender') && await page.locator('[data-test=breadcrumbs] a', { hasText: 'Kalender' }).count() === 1, 'event: Kalender is a link', crumbs)

// phone: none
await page.setViewportSize({ width: 390, height: 800 })
await page.waitForTimeout(400)
check(await page.locator('[data-test=breadcrumbs]').count() === 0, 'no breadcrumbs on a phone')

await browser.close()
finish()
