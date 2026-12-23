// Introduction (#121): offered once at the first sign-in ("Später" asks again at the next one), guided tour by role (steps, keys),
// the state is kept in the database per login, "Einführung wiederholen", phone with the drawer.
import { chromium } from 'playwright'
import { accounts, APP, check, finish, rest, shot, signIn } from './lib.mjs'

const browser = await chromium.launch()
const offer = page => page.locator('[data-test=tour-offer]')
const tour = page => page.locator('[data-test=tour]')
const stepTitle = page => page.locator('#tour-title')

console.log('1. The offer at the first sign-in')
const { page, errors } = await signIn(browser, accounts.admin, undefined, undefined, { tour: true })
await offer(page).waitFor({ timeout: 15_000 })
check(true, 'the first sign-in offers the introduction')
await shot(page, 'tour-offer')
await page.locator('[data-test=tour-later]').click()
await offer(page).waitFor({ state: 'detached', timeout: 5000 })
check(await page.locator('[data-test=checklist]').count() === 0, 'there is no checklist on the start page')
await page.reload()
await page.locator('.v-container').first().waitFor({ timeout: 15_000 })
await page.waitForTimeout(800)
check(await offer(page).count() === 0, '"Später" is not asked again in the same sign-in')
const [none] = await rest(page, 'onboarding?select=key').then(r => (r.length === 0 ? [true] : [false]))
check(none, 'and nothing is stored yet')

console.log('2. The tour')
await page.goto(APP + '/einstellungen')
await page.locator('[data-test=tour-repeat]').click()
await tour(page).waitFor({ timeout: 10_000 })
check((await stepTitle(page).textContent())?.includes('Willkommen'), 'starts on the welcome card')
check(await page.getByText(/Schritt 1 von \d+/).isVisible(), 'shows the progress')
await shot(page, 'tour-step-1')
await page.locator('[data-test=tour-next]').click()
await page.locator('.tour-hole').waitFor({ timeout: 5000 })
check((await stepTitle(page).textContent())?.includes('Suchen'), 'second step points at the search')
await shot(page, 'tour-step-2')
await page.keyboard.press('ArrowRight')
check((await stepTitle(page).textContent())?.includes('Mitglieder'), 'the arrow key goes on (members for the administration)')
await page.keyboard.press('ArrowLeft')
check((await stepTitle(page).textContent())?.includes('Suchen'), 'and back')
const titles = []
for (let i = 0; i < 30 && await page.locator('[data-test=tour-next]').textContent().then(t => t?.includes('Weiter')); i++) {
  titles.push((await stepTitle(page).textContent())?.trim())
  await page.locator('[data-test=tour-next]').click()
}
titles.push((await stepTitle(page).textContent())?.trim())
const navVisible = () => page.locator('.v-navigation-drawer').evaluate(el => el.getBoundingClientRect().right > 20 && getComputedStyle(el).visibility !== 'hidden')
check(await navVisible(), 'the navigation stays visible during the tour (#39)')
check(titles.includes('Verwaltung') && titles.includes('Kassenbuch') && titles.includes('Mails'), 'the administration sees Kassenbuch, Mails and Verwaltung', titles.join(', '))
const sidebar = await page.locator('.v-navigation-drawer [data-tour] .v-list-item-title').allTextContents()
const navSteps = titles.filter(t => sidebar.includes(t))
check(navSteps.join(',') === sidebar.filter(t => navSteps.includes(t)).join(','), 'the steps follow the side bar from top to bottom (#52)', navSteps.join(', '))
await shot(page, 'tour-last')
await page.locator('[data-test=tour-next]').click()
await tour(page).waitFor({ state: 'detached', timeout: 5000 })
check((await rest(page, 'onboarding?key=eq.tour&select=status'))[0]?.status === 'done', 'finishing is stored as done')
check(await navVisible(), 'and after it (#39)')

console.log('3. Cancel, remember')
await page.goto(APP + '/einstellungen')
await page.locator('[data-test=tour-repeat]').click()
await tour(page).waitFor({ timeout: 10_000 })
check((await rest(page, 'onboarding?select=key')).length === 0, 'repeating forgets the old state')
await page.keyboard.press('Escape')
await tour(page).waitFor({ state: 'detached', timeout: 5000 })
check((await rest(page, 'onboarding?key=eq.tour&select=status'))[0]?.status === 'skipped', 'Esc is stored as skipped')
await page.context().close()

console.log('4. A new sign-in: skipped is not offered again')
{
  const { page: again } = await signIn(browser, accounts.admin, undefined, undefined, { tour: true })
  await again.waitForTimeout(1500)
  check(await offer(again).count() === 0, 'no offer after skipping')
  await again.goto(APP + '/einstellungen')
  await again.locator('[data-test=tour-repeat]').click()
  await tour(again).waitFor({ timeout: 10_000 })
  await again.keyboard.press('Escape')
  await again.context().close()
}

console.log('5. A parent sees other steps; phone')
{
  const { page: mobile } = await signIn(browser, accounts.parent, { width: 390, height: 800 }, undefined, { tour: true })
  await offer(mobile).waitFor({ timeout: 15_000 })
  await mobile.locator('[data-test=tour-never]').waitFor()
  await mobile.locator('[data-test=tour-start]').click()
  await tour(mobile).waitFor({ timeout: 10_000 })
  const seen = []
  for (let i = 0; i < 30; i++) {
    seen.push((await stepTitle(mobile).textContent())?.trim())
    if ((await mobile.locator('[data-test=tour-next]').textContent())?.includes('Fertig')) {
      break
    }
    if (seen.at(-1) === 'Kalender') {
      await mobile.waitForTimeout(500)
      check(await mobile.locator('.v-navigation-drawer--active, .v-navigation-drawer').first().isVisible(), 'a navigation step opens the drawer on a phone')
      await shot(mobile, 'tour-phone-nav')
    }
    await mobile.locator('[data-test=tour-next]').click()
  }
  check(!seen.includes('Kassenbuch') && !seen.includes('Verwaltung') && !seen.includes('Mails'), 'a parent gets no finance, mail or administration steps', seen.join(', '))
  check(seen.includes('Mein Konto'), 'but the account with the family history')
  const card = await mobile.locator('.tour-card').boundingBox()
  check(card.width <= 390 && card.x >= 0, 'the card fits the phone')
  await mobile.locator('[data-test=tour-next]').click()
  await mobile.context().close()
}

console.log('6. A tablet: the navigation is a drawer that the tour opens')
{
  const { page: tablet } = await signIn(browser, accounts.admin, { width: 1000, height: 800 }, undefined, { tour: true })
  await tablet.goto(APP + '/einstellungen')
  await tablet.locator('[data-test=tour-repeat]').click()
  await tour(tablet).waitFor({ timeout: 10_000 })
  await tablet.locator('[data-test=tour-next]').click()
  await tablet.locator('[data-test=tour-next]').click()
  check((await stepTitle(tablet).textContent())?.includes('Mitglieder'), 'third step is the navigation entry')
  await tablet.waitForTimeout(700)
  await tablet.locator('.tour-hole').waitFor({ timeout: 5000 })
  const hole = await tablet.locator('.tour-hole').boundingBox()
  const cardBox = await tablet.locator('.tour-card').boundingBox()
  check(hole.width > 100 && hole.x >= 0, 'the drawer is open and the entry is lit')
  check(cardBox.x > hole.x + hole.width - 1, 'the card stands beside it, not at the edge of the page')
  await shot(tablet, 'tour-tablet')
  await tablet.keyboard.press('Escape')
  await tablet.context().close()
}

check(errors.length === 0, 'no request errors', errors.join('; '))
await browser.close()
finish()
