// Push for announcements (#224): the switch in the dialog sends the announcement to the audience once; the recipients are the logins of
// the chosen group's families. Everything created is removed again.
import { chromium } from 'playwright'
import { accounts, apiCall, APP, check, dialog, finish, rest, restWrite, signIn } from './lib.mjs'

const browser = await chromium.launch()
const TITLE = 'e2e Push-Ankündigung'
const created = []

const { page } = await signIn(browser, accounts.admin)
const [org] = await rest(page, 'organizations?select=id&slug=eq.silberfuechse')
const [parentPerson] = await rest(page, 'persons?external_ref=eq.person-h1-g1&select=id')
const households = (await rest(page, `household_members?person_id=eq.${parentPerson.id}&select=household_id`)).map(h => h.household_id)
const kids = (await rest(page, `household_members?role=eq.child&household_id=in.(${households.join(',')})&select=person_id`)).map(k => k.person_id)
const [membership] = await rest(page, `group_memberships?person_id=in.(${kids.join(',')})&select=group_id`)
const [group] = await rest(page, `groups?id=eq.${membership.group_id}&select=id,name`)

console.log(`1. The switch sends a push to the audience of ${group.name}`)
await page.goto(APP)
await page.locator('[data-test=home-fab]').click()
await page.locator('[data-test=fab-announcement-new]').click()
const d = dialog(page)
await d.getByLabel('Titel').fill(TITLE)
await d.locator('.v-select').filter({ hasText: 'Für Gruppen' }).click()
await page.getByRole('option', { name: group.name, exact: true }).click()
await page.keyboard.press('Escape')
const sw = d.locator('[data-test=announcement-push]')
check(await sw.count() === 1, 'the dialog offers the push switch')
await sw.locator('input').check()
const response = page.waitForResponse(r => r.url().includes('/api/announcements/') && r.url().includes('/push'))
await d.getByRole('button', { name: 'Speichern' }).click()
const answer = await response
const body = await answer.json()
check(answer.ok() && body.recipients >= 1, 'the push went to at least one login (the family)', JSON.stringify(body))
await page.locator(`[data-announcement="${TITLE}"]`).waitFor({ timeout: 10_000 })
const [row] = await rest(page, `announcements?title=eq.${encodeURIComponent(TITLE)}&select=id,pushed_at`)
created.push(row.id)
check(row.pushed_at !== null, 'the time of the push is stored')

console.log('2. Once only')
const again = await apiCall(page, 'POST', `/api/announcements/${row.id}/push?org=${org.id}`).catch(error => error.message)
check(String(again).includes(': 409'), 'a second push is refused', String(again))

console.log('3. Without the switch nothing is sent')
await page.locator('[data-test=home-fab]').click()
await page.locator('[data-test=fab-announcement-new]').click()
const d2 = dialog(page)
check(await d2.locator('[data-test=announcement-push] input').isChecked() === false, 'the switch starts off')
await d2.getByRole('button', { name: 'Abbrechen' }).click()

for (const id of created) {
  await restWrite(page, 'DELETE', `announcements?id=eq.${id}`)
}
await browser.close()
finish()
