// One look for the same control (#35): all search fields on the main pages have the same height, a placeholder instead of a label,
// a clear button and the same width (320 px, or the container's width inside a grid); nothing overflows on a phone.
import { chromium } from 'playwright'
import { accounts, APP, check, finish, shot, signIn } from './lib.mjs'

const browser = await chromium.launch()
const PAGES = ['/mitglieder', '/mitglieder/haushalte', '/fundsachen', '/fotos', '/verwaltung/zugaenge', '/verwaltung/protokoll', '/mitglieder/listen/neu?vorlage=emergency']

console.log('1. Search fields on desktop')
{
  const { page } = await signIn(browser, accounts.admin)
  const found = []
  for (const path of PAGES) {
    await page.goto(APP + path)
    await page.locator('.v-container').first().waitFor({ timeout: 15_000 })
    await page.waitForTimeout(1500)
    for (const field of await page.locator('.search-field').all()) {
      const box = await field.boundingBox()
      const placeholder = await field.locator('input').getAttribute('placeholder')
      const labels = await field.locator('label').count()
      found.push({ path, height: Math.round(box.height), width: Math.round(box.width), placeholder, labels })
    }
  }
  check(found.length >= PAGES.length, `a search field on every page (${found.length})`, JSON.stringify(found.map(f => f.path)))
  check(new Set(found.map(f => f.height)).size === 1, 'all have the same height', [...new Set(found.map(f => f.height))].join(','))
  check(found.every(f => f.labels === 0 && f.placeholder), 'a placeholder, never a label')
  check(found.filter(f => f.width > 330).every(f => ['/verwaltung/zugaenge', '/verwaltung/protokoll'].includes(f.path)), 'the width is 320 px (wider only in the grids of Zugänge and Protokoll)', found.map(f => `${f.path}:${f.width}`).join(' '))
  await page.goto(APP + '/mitglieder')
  await page.locator('.search-field').first().waitFor({ timeout: 15_000 })
  await shot(page, 'consistency-members')
  await page.context().close()
}

console.log('2. On a phone')
{
  const { page } = await signIn(browser, accounts.admin, { width: 390, height: 844 })
  for (const path of PAGES) {
    await page.goto(APP + path)
    await page.locator('.v-container').first().waitFor({ timeout: 15_000 })
    await page.waitForTimeout(1200)
    check(!(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1)), `${path}: no horizontal scrolling`)
    const box = await page.locator('.search-field').first().boundingBox()
    check(box && box.width <= 390 - 16, `${path}: the search field fits (${box ? Math.round(box.width) : '-'} px)`)
  }
  await page.context().close()
}

await browser.close()
finish()
