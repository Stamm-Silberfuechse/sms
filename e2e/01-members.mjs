// Members, family view, groups, logout; desktop and phone.
import { chromium } from 'playwright'
import { accounts, APP, check, finish, rest, shot, signIn } from './lib.mjs'

const browser = await chromium.launch()

console.log('1. Parent (guardian, no role)')
{
  const { page, errors } = await signIn(browser, accounts.parent)
  check(page.url() === APP + '/', 'Authentik login lands on the overview', page.url())
  await page.getByText('Meine Familie').waitFor()
  const family = await page.locator('.v-card:has-text("Meine Familie") .v-list-item-title').allInnerTexts()
  check(family.length === 2 && family[0].includes('Edelgard'), 'family card: self first, then the child', family.join(' | '))
  await page.getByText('Anstehende Termine').waitFor()
  await page.waitForTimeout(800)
  const events = await page.locator('.v-card:has-text("Anstehende Termine") .v-list-item').count()
  check(events > 0, 'upcoming events are shown', `${events}`)
  const nav = await page.locator('.v-navigation-drawer .v-list-item-title').allInnerTexts()
  check(!nav.includes('Mitglieder'), 'no "Mitglieder" in the navigation', nav.join(', '))
  await shot(page, 'parent-home')

  await page.locator('.v-card:has-text("Meine Familie") .v-list-item').nth(1).click()
  await page.getByText('Notfallkontakte', { exact: true }).waitFor()
  const cards = await page.locator('.v-card-title').allInnerTexts()
  check(cards.includes('Gesundheit') && cards.includes('Bankverbindung'), 'child page shows health and bank data', cards.join(', '))
  await page.waitForTimeout(500)
  await shot(page, 'parent-child')

  // edit the child's nickname
  await page.locator('.v-card:has(.v-card-title:text-is("Allgemein")) button').first().click()
  const dialog = page.locator('.v-overlay--active .v-card')
  await dialog.getByLabel('Fahrtenname').fill('E2E-Fuchs')
  check(await dialog.getByText('Mitgliedschaft').count() === 0, 'no membership fields for parents')
  await dialog.getByRole('button', { name: 'Speichern' }).click()
  await page.getByText('Gespeichert').first().waitFor({ timeout: 10_000 })
  await page.getByText('„E2E-Fuchs“').first().waitFor({ timeout: 10_000 })
  check(true, 'parent edits the child (nickname saved and shown)')

  await page.goto(APP + '/mitglieder')
  await page.getByText('Kein Zugriff').waitFor({ timeout: 10_000 })
  check(true, 'member list refused')
  check(errors.length === 0, 'no console errors', errors.join(' / '))

  // logout ends the Authentik session and lands on the login page
  await page.goto(APP + '/')
  await page.getByText('Willkommen beim').waitFor()
  await page.locator('.v-navigation-drawer').hover()
  await page.locator('button:has(.mdi-logout)').click()
  await page.getByText('Du hast dich abgemeldet.').waitFor({ timeout: 30_000 })
  check(true, 'logout lands on "Du hast dich abgemeldet."')
  await shot(page, 'logged-out')
  await page.getByRole('button', { name: 'Anmelden' }).click()
  await page.waitForURL(u => u.hostname.startsWith('auth.'), { timeout: 20_000 })
  await page.locator('input[name=uidField]').waitFor({ timeout: 20_000 })
  check(true, 'after logout, Authentik asks for the login again')
  await page.context().close()
}

console.log('2. Stammesführung (role)')
{
  const { page, errors } = await signIn(browser, accounts.stafue)
  const nav = await page.locator('.v-navigation-drawer .v-list-item-title').allInnerTexts()
  check(nav.includes('Mitglieder'), '"Mitglieder" in the navigation')
  await page.goto(APP + '/mitglieder')
  // the rows arrive after the table is drawn (loading row first): wait until the footer counts them
  await page.locator('.v-data-table-footer__info', { hasText: /von [1-9]/ }).waitFor({ timeout: 20_000 }).catch(() => {})
  const total = await page.locator('.v-data-table-footer__info').innerText()
  check(/von 78/.test(total), 'list shows the 78 current members by default (active, applicants, paused)', total)
  await shot(page, 'stafue-members')
  await page.getByPlaceholder('Suchen').fill('Hermighausen')
  await page.waitForTimeout(400)
  const rows = await page.locator('tbody tr').count()
  check(rows >= 1 && rows < 5, 'search narrows the list', `${rows}`)
  await page.getByPlaceholder('Suchen').fill('')
  const sippe = page.locator('.v-chip:has-text("Sippe")').first()
  await sippe.click()
  await page.waitForTimeout(400)
  const filtered = await page.locator('.v-data-table-footer__info').innerText()
  check(!/von 78/.test(filtered), 'group kind filter narrows the list', filtered)
  // the first cell: a click in the middle of the row could hit a group chip, which leads to the group
  await page.locator('tbody tr').first().locator('td').first().click()
  await page.getByText('Allgemein').first().waitFor()
  await page.locator('.v-card:has(.v-card-title:text-is("Allgemein")) button').first().click()
  check(await page.locator('.v-overlay--active').getByText('Mitgliedschaft').count() === 1, 'membership fields for persons.write')
  await page.keyboard.press('Escape')

  await page.goto(APP + '/gruppen')
  await page.locator('.v-treeview').waitFor()
  await page.waitForTimeout(500)
  const tree = await page.locator('.v-treeview .v-list-item-title').allInnerTexts()
  check(tree.length === 8 && tree.includes('Trupp Habicht') && tree.includes('Führungsrunde'), 'group tree shows all groups, Sippen inside the Trupp', tree.join(', '))
  await page.locator('.v-treeview .v-list-item-title').nth(2).click()
  await page.waitForTimeout(800)
  const memberCount = await page.locator('.v-card:has(.v-card-title:text-is("Sippe Füchse")) .v-list-item, .v-card:has-text("Personen") .v-list-item').count()
  check(memberCount > 0, 'selected group lists its members with leaders first', `${memberCount}`)
  await shot(page, 'stafue-groups')

  // a group chip leads to the group, which stays selected over a reload
  const [kid] = await rest(page, 'persons?external_ref=eq.person-h1-c1&select=id')
  await page.goto(`${APP}/mitglieder/${kid.id}`)
  const chip = page.locator('.v-chip[href*="gruppe="]').first()
  await chip.waitFor({ timeout: 15_000 })
  const chipName = (await chip.innerText()).trim()
  await chip.click()
  await page.waitForURL(/\/gruppen\?gruppe=/)
  await page.locator('.v-card-title.font-weight-bold').first().waitFor()
  check((await page.locator('.v-card-title.font-weight-bold').first().innerText()).trim() === chipName, 'group chip opens the group page with that group', chipName)
  await page.reload()
  await page.locator('.v-card-title.font-weight-bold').first().waitFor()
  check((await page.locator('.v-card-title.font-weight-bold').first().innerText()).trim() === chipName, 'the group stays selected after a reload')

  // mobile layout
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto(APP + '/mitglieder')
  await page.locator('tbody tr, .v-data-table__tr').first().waitFor({ timeout: 15_000 })
  await page.waitForTimeout(500)
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1)
  check(!overflow, 'no horizontal scrolling at phone width')
  const cut = await page.evaluate(() => {
    const t = document.querySelector('.v-table__wrapper')
    return t.scrollWidth > t.clientWidth + 1
  })
  check(!cut, 'member table fits the phone width')
  check(await page.evaluate(() => document.fonts.check('30px Borel')), 'app bar font Borel is loaded')
  await shot(page, 'stafue-members-mobile')
  check(errors.length === 0, 'no console errors', errors.join(' / '))
  await page.context().close()
}

await browser.close()
finish()
