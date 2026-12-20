// Media overview: tree of storage locations and folders, files with copies, uploader and usage; read-only; only with media.read.
import { chromium } from 'playwright'
import { accounts, APP, check, finish, shot, signIn } from './lib.mjs'

const browser = await chromium.launch()

console.log('1. Stammesführung')
{
  const { page, errors } = await signIn(browser, accounts.stafue)
  await page.goto(APP + '/verwaltung')
  await page.locator('.v-card-title').first().waitFor()
  const titles = await page.locator('.v-card-title').allInnerTexts()
  check(titles.includes('Dateien') && !titles.includes('Medien'), 'the administration page lists one page "Dateien" (no "Medien" any more)')
  await page.goto(APP + '/verwaltung/medien')
  await page.waitForURL(/\/verwaltung\/dateien$/, { timeout: 10_000 })
  check(true, 'the old "Medien" address leads to the page "Dateien"')
  await page.getByText('auf diesem Server').waitFor({ timeout: 15_000 })
  check(true, 'the storage location is named')
  const tree = page.locator('.v-treeview')
  await tree.getByText('Fotos', { exact: true }).waitFor()
  check(await tree.getByText('Profilbilder', { exact: true }).count() === 1, 'buckets are the first level of the tree')

  // expand "Fotos": the folders are named after the galleries, not by id
  await tree.locator('.v-list-item:has-text("Fotos")').first().locator('.v-btn').first().click()
  await page.waitForTimeout(1500)
  const folders = await tree.locator('.v-list-item').allInnerTexts()
  check(folders.length > 2, 'expanding a bucket loads its folders', `${folders.length}`)
  check(!folders.some(t => /^[\da-f]{8}-[\da-f]{4}-/.test(t.trim())), 'folders show names instead of ids', folders.slice(3).join(' | ').replace(/\n/g, ' '))
  // the first folder that is a gallery: the item right after the bucket "Fotos" (buckets without files aren't listed)
  const fotos = folders.findIndex(t => t.trim().startsWith('Fotos'))
  await tree.locator('.v-list-item').nth(fotos + 1).click()
  await page.locator('.media-row').first().waitFor({ timeout: 15_000 })
  const row = await page.locator('.media-row').first().innerText()
  check(/hochgeladen \d+\.\d+\.\d{4}/.test(row), 'a file shows when it was uploaded', row.split('\n').slice(0, 2).join(' / '))
  check(await page.locator('.media-row .v-chip').count() > 0, 'and its copies and what uses it')
  await page.waitForTimeout(1500)
  await shot(page, 'media')
  await page.getByLabel('Nur verwaiste').click({ force: true }).catch(() => {})

  await page.setViewportSize({ width: 390, height: 844 })
  await page.reload()
  await page.getByText('auf diesem Server').waitFor()
  check(!(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1)), 'the page fits a phone')
  await shot(page, 'media-mobile')
  check(errors.length === 0, 'no request errors', errors.join(' / '))
  await page.context().close()
}

console.log('2. Without media.read')
{
  const { page } = await signIn(browser, accounts.fr)
  await page.goto(APP + '/verwaltung/dateien')
  await page.waitForTimeout(1500)
  check(!page.url().includes('/verwaltung/dateien'), 'the Führungsrunde is sent away')
  await page.context().close()
}

await browser.close()
finish()
