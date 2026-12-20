// "Ich verwalte" (#133): switching between "Für mich" and "Als Haushalt" changes the persons the app acts for and the wording
// (Mein Konto, start page, registration page). A login without other persons only knows "mich".
import { chromium } from 'playwright'
import { accounts, APP, check, finish, rest, shot, signIn } from './lib.mjs'

const browser = await chromium.launch()
const [event] = await (async () => {
  const { page } = await signIn(browser, accounts.admin)
  const rows = await rest(page, 'events?registration=eq.true&registration_slug=not.is.null&select=registration_slug&limit=1')
  await page.context().close()
  return rows
})()

console.log('1. A parent switches between the household and herself')
const { page, errors } = await signIn(browser, accounts.parent)
await page.goto(APP + '/konto')
await page.locator('[data-test=mode-toggle]').waitFor({ timeout: 15_000 })
await page.getByText('Ich verwalte').first().waitFor()
check((await page.locator('[data-test=mode-household]').getAttribute('class'))?.includes('v-btn--active'), 'the household is the default')
const all = (await page.locator('.v-card:has-text("Ich verwalte") .v-list-item').count())
check(all >= 2, 'it lists me and the children', String(all))
await shot(page, 'mode-household')
await page.locator('[data-test=mode-self]').click()
await page.waitForTimeout(500)
check(await page.locator('.v-card:has-text("Ich verwalte") .v-list-item').count() === 1, '"Für mich" lists only me')
await shot(page, 'mode-self')
await page.goto(APP + '/')
await page.getByText('Willkommen beim').waitFor({ timeout: 15_000 })
await page.waitForTimeout(800)
check(await page.getByText('Meine Daten', { exact: true }).count() === 0, 'the start page has no card "Meine Daten"')
await page.goto(`${APP}/anmeldung/${event.registration_slug}`)
await page.getByText('Dich anmelden').waitFor({ timeout: 15_000 })
check(await page.getByRole('button', { name: /Mich anmelden/ }).count() + await page.getByText('Mich anmelden').count() >= 1, 'the registration offers "Mich anmelden" instead of a name')
await shot(page, 'mode-registration-self')
await page.goto(APP + '/konto')
await page.locator('[data-test=mode-household]').click()
await page.goto(`${APP}/anmeldung/${event.registration_slug}`)
await page.getByText('Aus deiner Familie').waitFor({ timeout: 15_000 })
check(true, 'as a household it is "Aus deiner Familie" again')
await page.context().close()

console.log('2. A login without other persons has nothing to choose')
{
  const { page: solo } = await signIn(browser, accounts.fr)
  await solo.goto(APP + '/konto')
  await solo.getByText('Ich verwalte').first().waitFor({ timeout: 15_000 })
  check(await solo.locator('[data-test=mode-toggle]').count() === 0, 'no switch')
  await solo.context().close()
}

check(errors.length === 0, 'no request errors', errors.join('; '))
await browser.close()
finish()
