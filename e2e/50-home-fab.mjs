// The start page's Fab menu and the management pages (#215, #216): no button in the overview, no empty Links card,
// a menu on a computer and a bottom sheet on a phone, tables on the pages; logins without rights have no Fab.
import { chromium } from 'playwright'
import { accounts, APP, check, finish, rest, restWrite, signIn } from './lib.mjs'

const browser = await chromium.launch()
const { page, errors } = await signIn(browser, accounts.admin, { width: 1280, height: 900 })
const [org] = await rest(page, 'organizations?select=id&slug=eq.silberfuechse')
const saved = await rest(page, 'portal_links?select=id,organization_id,title,url,sort,portal_link_groups(group_id)')

console.log('1. Without links there is no card')
for (const l of saved) {
  await restWrite(page, 'DELETE', `portal_links?id=eq.${l.id}`)
}
await page.goto(APP + '/')
await page.locator('[data-test=home-fab]').waitFor({ timeout: 15_000 })
await page.waitForTimeout(800)
check(await page.locator('[data-test=portal-links]').count() === 0, 'no empty Links card, not even for the administration')
check(await page.getByRole('button', { name: 'Ankündigung', exact: true }).count() === 0, 'no announcement button in the overview')

console.log('2. The menu on a computer')
{
  // #137: in the corner, the same distance to the bottom as to the right
  const b = await page.locator('[data-test=home-fab]').boundingBox()
  const right = 1280 - b.x - b.width
  const bottom = 900 - b.y - b.height
  check(right === 24 && bottom === 24, 'the button sits in the bottom right corner (24 px to both edges)', `right ${right}, bottom ${bottom}`)
}
await page.locator('[data-test=home-fab]').click()
for (const t of ['fab-announcement-new', 'fab-announcements', 'fab-links']) {
  check(await page.locator(`[data-test=${t}]`).count() === 1, `the menu offers ${t}`)
}
await page.locator('[data-test=fab-announcements]').click()
await page.waitForURL('**/verwaltung/ankuendigungen')
await page.locator('[data-test=announcement-table]').waitFor()
check(true, 'announcements are managed on a page with a table')
await page.goto(APP + '/verwaltung/links')
await page.locator('[data-test=link-table]').waitFor()
await page.getByText('Noch keine Links').waitFor({ timeout: 10_000 })
check(true, 'the links table is empty')
await page.locator('[data-test=link-new]').click()
await page.getByLabel('Titel').fill('E2E Fab-Link')
await page.getByLabel('Adresse').fill('https://example.org/fab')
await page.getByRole('button', { name: 'Speichern' }).click()
await page.locator('[data-test=link-table] tbody tr:has-text("E2E Fab-Link")').waitFor({ timeout: 10_000 })
check(true, 'a link is created on the page')
await page.goto(APP + '/')
await page.locator('[data-test=portal-links]').waitFor({ timeout: 15_000 })
check(true, 'now the card is there')

console.log('3. The bottom sheet on a phone')
await page.setViewportSize({ width: 390, height: 844 })
await page.goto(APP + '/')
{
  const b = await page.locator('[data-test=home-fab]').boundingBox()
  const right = 390 - b.x - b.width
  const bottom = 844 - b.y - b.height
  check(right === 16 && bottom === 16, 'on a phone 16 px to both edges', `right ${right}, bottom ${bottom}`)
}
await page.locator('[data-test=home-fab]').click()
await page.locator('[data-test=fab-links]').waitFor()
check(await page.locator('.v-bottom-sheet [data-test=fab-links], .v-overlay--active [data-test=fab-links]').count() === 1, 'a phone gets a bottom sheet')
await page.screenshot({ path: '/w/shots/home-fab-phone.png' })

console.log('4. Cleaning up, and a login without rights')
for (const l of await rest(page, 'portal_links?title=eq.E2E%20Fab-Link&select=id')) {
  await restWrite(page, 'DELETE', `portal_links?id=eq.${l.id}`)
}
for (const { portal_link_groups: groups, ...l } of saved) {
  await restWrite(page, 'POST', 'portal_links', l)
  if (groups.length > 0) {
    await restWrite(page, 'POST', 'portal_link_groups', groups.map(g => ({ organization_id: l.organization_id, link_id: l.id, group_id: g.group_id })))
  }
}
check((await rest(page, `portal_links?organization_id=eq.${org.id}&select=id`)).length === saved.length, 'the links are as before')
{
  const parent = await signIn(browser, accounts.parent)
  await parent.page.goto(APP + '/')
  await parent.page.waitForTimeout(1500)
  check(await parent.page.locator('[data-test=home-fab]').count() === 0, 'a parent has no Fab button')
  await parent.page.context().close()
}
check(errors.length === 0, 'no request errors', errors.join('; '))
await browser.close()
finish()
