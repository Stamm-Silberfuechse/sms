// Search and navigation dialog (#36): open with Ctrl+K and "/", find a member by first name, jump with Enter, "g m" navigates,
// "?" lists the shortcuts, a parent only finds the own family and no admin pages, fullscreen on a phone.
import { chromium } from 'playwright'
import { accounts, APP, check, finish, rest, shot, signIn } from './lib.mjs'

const browser = await chromium.launch()
const palette = page => page.locator('.palette')
const input = page => page.getByPlaceholder(/^Suchen:/)

console.log('1. Open, search, jump')
{
  const { page, errors } = await signIn(browser, accounts.admin)
  const [kid] = await rest(page, 'persons?external_ref=eq.person-h1-c1&select=id,first_name,last_name')
  await page.keyboard.press('Control+k')
  await input(page).waitFor({ timeout: 10_000 })
  check(true, 'Ctrl+K opens the dialog')
  await shot(page, 'search-empty')
  await input(page).fill(kid.first_name)
  await palette(page).getByText(`${kid.first_name} ${kid.last_name}`).first().waitFor({ timeout: 10_000 })
  check(await palette(page).locator('[role=option]').count() >= 1, 'the first name finds the member')
  await shot(page, 'search-person')
  await page.keyboard.press('Enter')
  await page.waitForURL(/\/mitglieder\/[0-9a-f-]+$/, { timeout: 10_000 })
  check(page.url().includes('/mitglieder/'), 'Enter opens the first result')
  await page.keyboard.press('Escape')

  // from one member page to another: the page shows the new one (#145)
  const [other] = await rest(page, `persons?id=neq.${kid.id}&select=id,first_name,last_name,nickname&last_name=neq.${encodeURIComponent(kid.last_name)}&limit=1`)
  await page.keyboard.press('Control+k')
  await input(page).fill(`${other.first_name} ${other.last_name}`)
  await palette(page).getByText(`${other.first_name} ${other.last_name}`).first().waitFor({ timeout: 10_000 })
  await page.keyboard.press('Enter')
  await page.waitForURL(new RegExp(`/mitglieder/${other.id}$`), { timeout: 10_000 })
  // the heading carries the Fahrtenname like fullName(): Vorname „Fahrtenname“ Nachname
  const heading = other.nickname ? `${other.first_name} „${other.nickname}“ ${other.last_name}` : `${other.first_name} ${other.last_name}`
  await page.getByRole('heading', { name: heading }).first().waitFor({ timeout: 10_000 })
  check(true, 'from a member to another member the page shows the other one')

  await page.goto(APP + '/kalender')
  await page.locator('.v-container').first().waitFor({ timeout: 15_000 })
  await page.keyboard.press('/')
  await input(page).waitFor({ timeout: 10_000 })
  check(true, '"/" opens it too')
  await input(page).fill('Mitgl')
  await palette(page).locator('[role=option]:has-text("Mitglieder")').first().waitFor({ timeout: 5000 })
  await page.keyboard.press('Escape')
  await page.waitForTimeout(400)
  check(await page.locator('.palette').count() === 0 || !(await page.locator('.palette').isVisible()), 'Esc closes it')

  console.log('2. Shortcuts')
  await page.keyboard.press('g')
  await page.keyboard.press('m')
  await page.waitForURL(/\/mitglieder$/, { timeout: 10_000 })
  check(true, '"g m" goes to Mitglieder')
  await page.getByPlaceholder('Suchen', { exact: true }).click()
  await page.keyboard.type('g')
  await page.waitForTimeout(300)
  check(page.url().endsWith('/mitglieder'), 'typing in a field triggers nothing')
  await page.keyboard.press('Escape')
  await page.locator('body').click({ position: { x: 700, y: 20 } })
  await page.keyboard.press('?')
  await page.getByText('Tastenkürzel').first().waitFor({ timeout: 10_000 })
  check(await page.getByText('Mein Konto').count() >= 1, '"?" lists the shortcuts')
  check(errors.length === 0, 'no request errors', errors.join('; '))
  await page.context().close()
}

console.log('3. A parent only finds the own family and no admin pages')
{
  const { page } = await signIn(browser, accounts.parent)
  const kids = await rest(page, 'persons?select=first_name,last_name')
  await page.getByRole('button', { name: /Suchen/ }).first().click()
  await input(page).waitFor({ timeout: 10_000 })
  await input(page).fill('Verwaltung')
  await page.waitForTimeout(600)
  check(await palette(page).locator('[role=option]:has-text("Zugänge")').count() === 0, 'no admin pages in the results')
  await input(page).fill(kids[0].first_name)
  await palette(page).locator('[role=option]').first().waitFor({ timeout: 10_000 })
  check(true, 'the own family is found')
  await input(page).fill('Beer')
  await page.waitForTimeout(800)
  check(kids.some(k => k.last_name === 'Beer') || await palette(page).locator('[role=option]:has-text("Beer")').count() === 0, 'members outside the family are not found')
  await page.context().close()
}

console.log('4. On a phone the dialog is fullscreen')
{
  const { page } = await signIn(browser, accounts.admin, { width: 390, height: 844 })
  await page.getByRole('button', { name: 'Suchen' }).click()
  await input(page).waitFor({ timeout: 10_000 })
  await page.waitForTimeout(600)
  const box = await palette(page).boundingBox()
  check(Math.abs(box.width - 390) <= 1, `the dialog fills the screen (${Math.round(box.width)} px wide)`)
  await shot(page, 'search-phone')
  await page.context().close()
}

await browser.close()
finish()
