// Rollentausch: an administrator looks at the app as another role (#191).
import { chromium } from 'playwright'
import { accounts, check, finish, rest, shot, signIn } from './lib.mjs'

const browser = await chromium.launch()
const navTitles = async page => (await page.locator('.v-navigation-drawer .v-list-item-title').allInnerTexts()).map(t => t.trim())

console.log('1. Only administrators get the switch')
{
  const { page } = await signIn(browser, accounts.fr)
  check(await page.locator('[data-test=view-as]').count() === 0, 'the Führungsrunde has no switch')
  await page.context().close()
}

const { page, errors } = await signIn(browser, accounts.admin, { width: 1400, height: 900 })
const before = await navTitles(page)
check(before.includes('Verwaltung') && before.includes('Kassenbuch') && before.includes('Mails'), 'the administrator sees everything', before.join(', '))
const allPersons = (await rest(page, 'persons?select=id&limit=1000')).length

console.log('2. As Kassenwart')
await page.locator('[data-test=view-as]').click()
await page.getByRole('option', { name: /Kassenwart/ }).or(page.locator('.v-overlay--active .v-list-item', { hasText: 'Kassenwart' })).first().click()
await page.locator('[data-test=view-as-banner]').waitFor({ timeout: 20_000 })
check((await page.locator('[data-test=view-as-banner]').innerText()).includes('Kassenwart'), 'the banner names the role')
const kasse = await navTitles(page)
check(kasse.includes('Kassenbuch') && !kasse.includes('Mails') && !kasse.includes('Verwaltung'), 'only what the Kassenwart sees', kasse.join(', '))
await shot(page, 'view-as-kasse')

console.log('3. As member: only the own data')
await page.locator('[data-test=view-as]').click()
await page.locator('[data-test=view-as-member]').click()
await page.locator('[data-test=view-as-banner]').waitFor({ timeout: 20_000 })
const member = await navTitles(page)
check(!member.includes('Kassenbuch') && !member.includes('Verwaltung') && !member.includes('Mitglieder'), 'no administration, no finances, no member list', member.join(', '))
const asMember = (await rest(page, 'persons?select=id&limit=1000')).length
check(asMember < allPersons, 'the database returns only the member\'s data', `${asMember} of ${allPersons}`)

console.log('4. Back to the own role')
await page.locator('[data-test=view-as-back]').click()
await page.locator('[data-test=view-as]').waitFor({ timeout: 20_000 })
check(await page.locator('[data-test=view-as-banner]').count() === 0, 'the banner is gone')
check((await navTitles(page)).includes('Verwaltung'), 'the administrator\'s navigation is back')
check((await rest(page, 'persons?select=id&limit=1000')).length === allPersons, 'all data again')
check(errors.length === 0, 'no console or request errors', errors.join(' | '))
await browser.close()
finish()
