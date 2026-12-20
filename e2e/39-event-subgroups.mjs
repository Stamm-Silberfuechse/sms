// The groups of an event: choosing a group drops its subgroups, which are shown as included (#182).
import { chromium } from 'playwright'
import { accounts, APP, check, dialog, finish, rest, signIn } from './lib.mjs'

const browser = await chromium.launch()
const { page, errors } = await signIn(browser, accounts.stafue)
const groups = await rest(page, 'groups?select=id,name,parent_id')
const parent = groups.find(g => groups.some(c => c.parent_id === g.id) && g.parent_id !== null)
const child = groups.find(c => c.parent_id === parent.id)

console.log(`1. New event: ${child.name}, then ${parent.name}`)
await page.goto(APP + '/kalender')
await page.getByRole('button', { name: 'Neuer Termin' }).first().click()
const d = dialog(page)
const select = d.locator('.v-select').filter({ hasText: 'Für Gruppen' })
const chips = () => select.locator('.v-chip').allInnerTexts()
await select.click()
await page.getByRole('option', { name: child.name, exact: true }).click()
check((await chips()).includes(child.name), 'the subgroup is chosen')
await page.getByRole('option', { name: parent.name, exact: true }).click()
await page.waitForTimeout(300)
check(JSON.stringify(await chips()) === JSON.stringify([parent.name]), 'choosing its group drops the subgroup', (await chips()).join(', '))
const option = page.locator('.v-overlay--active .v-list-item', { hasText: child.name })
check(await option.getAttribute('class').then(c => c.includes('v-list-item--disabled')), 'the subgroup cannot be chosen any more')
check((await option.innerText()).includes(`in ${parent.name} enthalten`), 'and says it is included')
await page.screenshot({ path: '/w/shots/event-subgroups.png' })
await page.keyboard.press('Escape')
await page.keyboard.press('Escape')

check(errors.length === 0, 'no request errors', errors.join('; '))
await browser.close()
finish()
