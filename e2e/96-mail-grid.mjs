// Mail-Einstellungen: Absenderzeilen im Raster der übrigen Felder (#124); auf dem Handy trennt eine Linie die Paare.
import { chromium } from 'playwright'
import { accounts, APP, check, finish, signIn } from './lib.mjs'

const browser = await chromium.launch()
function box (loc) {
  return loc.evaluate(e => {
    const r = e.closest('.v-input').getBoundingClientRect()
    return { x: Math.round(r.left), w: Math.round(r.width) }
  })
}

console.log('1. Desktop: the same two columns as the server fields')
{
  const { page, errors } = await signIn(browser, accounts.admin, { width: 1280, height: 1000 })
  await page.goto(`${APP}/verwaltung/organisation?tab=mail`)
  await page.getByLabel('Server').first().waitFor()
  await page.locator('[data-test=sender-name]').first().waitFor()
  const before = await page.locator('[data-test=sender-name]').count()
  await page.getByRole('button', { name: 'Absendeadresse', exact: true }).click()
  const name = await box(page.locator('[data-test=sender-name] input').last())
  const address = await box(page.locator('[data-test=sender-address] input').last())
  const user = await box(page.getByLabel('Anmeldename'))
  const password = await box(page.getByLabel('Passwort', { exact: true }))
  check(name.x === user.x && name.w === user.w, 'Name lines up with Anmeldename', JSON.stringify({ name, user }))
  check(address.x === password.x && address.w === password.w, 'Adresse lines up with Passwort', JSON.stringify({ address, password }))
  await page.locator('[data-test=sender-address]').last().getByRole('button', { name: 'Absendeadresse entfernen' }).click()
  check(await page.locator('[data-test=sender-name]').count() === before, 'the remove button inside the field takes the line away')
  check(before > 1 || await page.getByRole('button', { name: 'Absendeadresse entfernen' }).count() === 0, 'a single sender cannot be removed')
  check(errors.length === 0, 'no request errors', errors.join(' / '))
  await page.context().close()
}

console.log('2. Phone: pairs are kept apart')
{
  const { page } = await signIn(browser, accounts.admin, { width: 390, height: 900 })
  await page.goto(`${APP}/verwaltung/organisation?tab=mail`)
  await page.locator('[data-test=sender-name]').first().waitFor()
  await page.getByRole('button', { name: 'Absendeadresse', exact: true }).click()
  const n = await page.locator('[data-test=sender-name]').count()
  const lines = await page.locator('form .v-divider:visible').count()
  check(n >= 2 && lines === n - 1, 'one line between each pair', JSON.stringify({ n, lines }))
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)
  check(!overflow, 'no horizontal scrolling')
  await page.context().close()
}

await browser.close()
finish()
