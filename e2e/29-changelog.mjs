// Changelog (#75): Einstellungen -> Über diese Installation -> "Änderungen" opens the page; it has version cards, the unreleased
// section on dev, and no images.
import { chromium } from 'playwright'
import { accounts, APP, check, finish, shot, signIn } from './lib.mjs'

const browser = await chromium.launch()

console.log('1. From the settings to the changelog')
{
  const { page } = await signIn(browser, accounts.admin)
  await page.goto(APP + '/einstellungen')
  await page.getByRole('link', { name: 'Änderungen' }).waitFor({ timeout: 15_000 })
  const gh = page.getByRole('link', { name: 'GitHub' })
  check(await gh.getAttribute('href') === 'https://github.com/Stamm-Silberfuechse/sms' && await gh.getAttribute('target') === '_blank', 'a GitHub button opens the repository in a new tab')
  await page.getByRole('link', { name: 'Änderungen' }).click()
  await page.waitForURL('**/aenderungen')
  await page.getByText('Noch nicht veröffentlicht').waitFor({ timeout: 10_000 })
  check(true, 'the button opens /aenderungen')
  const cards = await page.locator('.v-card').count()
  check(cards >= 2, `version cards (${cards})`)
  check((await page.locator('.v-container img').count()) === 0, 'no images on the page')
  check((await page.getByText('2026.10.23+4').count()) > 0, 'an older version is listed')
  await shot(page, 'changelog')

  await page.keyboard.press('Control+K')
  await page.keyboard.type('Änderungen')
  check((await page.getByRole('option', { name: /Änderungen/ }).count()) > 0, 'the search dialog finds the page')
  await page.context().close()
}

await browser.close()
finish()
