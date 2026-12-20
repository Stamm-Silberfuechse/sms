// Announcements (#74): a writer creates one for a group with a link, the group's family sees it on the start page and the button works,
// another family doesn't; the event dialog's switch opens the prefilled announcement. Everything created is removed again.
import { chromium } from 'playwright'
import { accounts, APP, check, dialog, finish, rest, restWrite, shot, signIn } from './lib.mjs'

const browser = await chromium.launch()
const TITLE = 'e2e Ankündigung'
const created = []

const { page: admin } = await signIn(browser, accounts.admin)
const [org] = await rest(admin, 'organizations?select=id&slug=eq.silberfuechse')

// the group of the parent's child (the parent's own kid's membership), and one the other family is not part of
const [parentPerson] = await rest(admin, 'persons?external_ref=eq.person-h1-g1&select=id')
const kids = await rest(admin, `household_members?select=person_id,role,household_id&household_id=in.(${(await rest(admin, `household_members?person_id=eq.${parentPerson.id}&select=household_id`)).map(h => h.household_id).join(',')})`)
const kidIds = kids.filter(k => k.role === 'child').map(k => k.person_id)
const memberships = await rest(admin, `group_memberships?person_id=in.(${kidIds.join(',')})&select=group_id`)
const [group] = await rest(admin, `groups?id=eq.${memberships[0].group_id}&select=id,name`)

console.log(`1. A writer creates an announcement for ${group.name}`)
await admin.goto(APP)
await admin.locator('[data-test=home-fab]').waitFor({ timeout: 15_000 })
check(await admin.getByRole('button', { name: 'Ankündigung', exact: true }).count() === 0, 'no button in the overview any more (#215)')
await admin.locator('[data-test=home-fab]').click()
await admin.locator('[data-test=fab-announcement-new]').click()
const d = dialog(admin)
await d.getByLabel('Titel').fill(TITLE)
await admin.waitForTimeout(600)
const editorWidth = (await d.locator('.rte').boundingBox()).width
const titleWidth = (await d.locator('.v-text-field').first().boundingBox()).width
check(Math.abs(editorWidth - titleWidth) < 2, 'the text editor is as wide as the title field (#120)', `${editorWidth} / ${titleWidth}`)
await d.locator('.ProseMirror, [contenteditable="true"]').first().fill('Bitte <script>alert(1)</script> anmelden!')
await d.getByRole('button', { name: 'Link hinzufügen' }).click()
await d.getByLabel('Beschriftung').fill('Zu den Einstellungen')
await d.getByLabel('Adresse').fill('/einstellungen')
await d.locator('.v-select').filter({ hasText: 'Für Gruppen' }).click()
await admin.getByRole('option', { name: group.name, exact: true }).click()
await admin.keyboard.press('Escape')
await d.getByRole('button', { name: 'Speichern' }).click()
await admin.locator(`[data-announcement="${TITLE}"]`).waitFor({ timeout: 10_000 })
const [row] = await rest(admin, `announcements?title=eq.${encodeURIComponent(TITLE)}&select=*,announcement_groups(group_id)`)
created.push(row.id)
check(row.links.length === 1 && row.links[0].url === '/einstellungen', 'the link is stored')
check(row.announcement_groups.length === 1 && row.announcement_groups[0].group_id === group.id, 'for the chosen group')
check(row.visible_until !== null, 'with an end (30 days by default)')
check(!(await admin.locator(`[data-announcement="${TITLE}"] script`).count()), 'a script in the text does not end up on the page')
await shot(admin, 'announcements')

console.log('2. The family sees it, others do not')
{
  const { page } = await signIn(browser, accounts.parent)
  const card = page.locator(`[data-announcement="${TITLE}"]`)
  await card.waitFor({ timeout: 15_000 })
  check(true, 'the parent sees the announcement')
  check((await page.locator('[data-test=home-fab]').count()) === 0, 'and has no Fab button to create one')
  await card.getByRole('link', { name: 'Zu den Einstellungen' }).click()
  await page.waitForURL('**/einstellungen')
  check(true, 'the internal link opens the page in the app')
  await page.context().close()
}
{
  const { page } = await signIn(browser, accounts.other)
  await page.waitForTimeout(1500)
  check((await page.locator(`[data-announcement="${TITLE}"]`).count()) === 0, 'another family does not see it')
  await page.context().close()
}

console.log('3. The event dialog offers it')
await admin.goto(APP + '/kalender')
await admin.getByRole('button', { name: 'Neuer Termin' }).click()
const e = dialog(admin)
await e.getByLabel('Titel').first().fill('e2e Ankündigungs-Termin')
await e.getByLabel('Auch als Ankündigung veröffentlichen').check()
await e.getByRole('button', { name: 'Anlegen' }).click()
await admin.getByRole('heading', { name: 'Neue Ankündigung' }).or(admin.getByText('Neue Ankündigung')).first().waitFor({ timeout: 15_000 })
check(await dialog(admin).getByLabel('Titel').inputValue() === 'e2e Ankündigungs-Termin', 'the announcement opens with the title of the event')
check(await dialog(admin).getByLabel('Beschriftung').inputValue() === 'Zum Termin', 'and a button to the event')
await dialog(admin).getByRole('button', { name: 'Abbrechen' }).click()
for (const ev of await rest(admin, `events?title=eq.${encodeURIComponent('e2e Ankündigungs-Termin')}&select=id`)) {
  await restWrite(admin, 'DELETE', `events?id=eq.${ev.id}`)
}

for (const id of created) {
  await restWrite(admin, 'DELETE', `announcements?id=eq.${id}`)
}
check((await rest(admin, `announcements?organization_id=eq.${org.id}&title=like.e2e*&select=id`)).length === 0, 'cleaned up')
await admin.context().close()
await browser.close()
finish()
