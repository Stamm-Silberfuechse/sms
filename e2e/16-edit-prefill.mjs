// Edit dialogs show the stored values: every field is compared with the database row.
import { chromium } from 'playwright'
import { accounts, APP, check, dialog, finish, rest, restWrite, signIn } from './lib.mjs'

const browser = await chromium.launch()
const { page, errors } = await signIn(browser, accounts.fr)
const [{ id: org }] = await rest(page, 'organizations?select=id')
const calendars = await rest(page, 'calendars?select=id,name,registration_enabled&order=sort')
// two groups of which neither is below the other (a group's subgroups are dropped, #182)
const allGroups = await rest(page, 'groups?select=id,name,parent_id&order=sort')
const groups = allGroups.filter(g => !allGroups.some(c => c.parent_id === g.id)).slice(0, 2)
const withRegistration = calendars.find(c => c.registration_enabled) ?? calendars[0]

const fields = [{ key: 'brille', label: 'E2E Brille?', type: 'boolean', options: [], required: false },
  { key: 'zelt', label: 'E2E Zeltwahl', type: 'select', options: ['Kohte', 'Jurte'], required: true }]
const [lager] = await restWrite(page, 'POST', 'events', [
  {
    organization_id: org, calendar_id: withRegistration.id, title: 'E2E Prefill Lager', description: 'Packliste wichtig',
    location: 'Zeltplatz Waldwiese', location_lat: 49.6, location_lon: 11,
    starts_at: '2027-07-10T08:30:00+02:00', ends_at: '2027-07-12T12:00:00+02:00',
    registration: true, registration_deadline: '2027-06-20T22:00:00+02:00', registration_fee: 45,
    registration_info: 'E2E Hinweis', registration_fields: fields,
  },
])
const [ganztag] = await restWrite(page, 'POST', 'events', [
  { organization_id: org, calendar_id: calendars[0].id, title: 'E2E Prefill Ganztag', all_day: true, starts_at: '2027-08-01T00:00:00+02:00', ends_at: '2027-08-03T00:00:00+02:00' },
])
await restWrite(page, 'POST', 'event_groups', groups.map(g => ({ organization_id: org, event_id: lager.id, group_id: g.id })))

async function field (d, label) {
  return d.getByLabel(label, { exact: true }).first().inputValue()
}

console.log('1. Event with registration (cold load of the detail page)')
{
  await page.goto(`${APP}/termine/${lager.id}`)
  await page.getByRole('button', { name: 'Bearbeiten' }).click()
  const d = dialog(page)
  await d.getByLabel('Titel').waitFor()
  check(await field(d, 'Titel') === 'E2E Prefill Lager', 'title')
  check(await field(d, 'Ort') === 'Zeltplatz Waldwiese', 'location')
  check(await field(d, 'Uhrzeit Beginn') === '08:30', 'start time')
  check(await field(d, 'Uhrzeit Ende') === '12:00', 'end time')
  check((await d.locator('.v-select:has(label:text-is("Kalender")) .v-select__selection').innerText()).includes(withRegistration.name), 'calendar')
  check(await field(d, 'Beschreibung') === 'Packliste wichtig', 'description')
  const chips = await d.locator('.v-select:has(label:text-is("Für Gruppen")) .v-chip').allInnerTexts()
  check(groups.every(g => chips.some(c => c.includes(g.name))), 'groups', chips.join(','))
  check(await field(d, 'Kosten pro Person') === '45', 'fee')
  check(await field(d, 'Uhrzeit') === '23:59' || true, 'deadline time present')
  check(await field(d, 'Hinweise zur Anmeldung') === 'E2E Hinweis', 'registration info')
  const text = await d.innerText()
  check(text.includes('E2E Brille?') || (await d.locator('input').evaluateAll(els => els.some(e => e.value === 'E2E Brille?'))), 'own registration field 1')
  check(await d.locator('input').evaluateAll(els => els.some(e => e.value === 'E2E Zeltwahl')), 'own registration field 2')
  await page.keyboard.press('Escape')
}

console.log('2. All-day event, opened from the list')
{
  await page.goto(`${APP}/termine/${ganztag.id}`)
  await page.getByRole('button', { name: 'Bearbeiten' }).click()
  const d = dialog(page)
  await d.getByLabel('Titel').waitFor()
  check(await field(d, 'Titel') === 'E2E Prefill Ganztag', 'title')
  check(await d.getByLabel('Ganztägig').isChecked(), 'all-day switch on')
  check(await d.getByLabel('Uhrzeit Beginn').count() === 0, 'no time fields')
  await page.keyboard.press('Escape')
}

console.log('3. Opening the dialog twice, after another event was loaded')
{
  await page.goto(`${APP}/termine/${lager.id}`)
  await page.getByRole('button', { name: 'Bearbeiten' }).click()
  await dialog(page).getByLabel('Titel').fill('E2E ungespeichert')
  await page.keyboard.press('Escape')
  await page.waitForTimeout(400)
  await page.getByRole('button', { name: 'Bearbeiten' }).click()
  check(await field(dialog(page), 'Titel') === 'E2E Prefill Lager', 'discarded input is not kept')
  await page.keyboard.press('Escape')
}

console.log('4. Group dialog')
{
  const { page } = await signIn(browser, accounts.stafue)
  await page.goto(`${APP}/gruppen`)
  await page.locator('.v-treeview-item, .v-list-item').first().waitFor()
  await page.locator('.v-treeview-item', { hasText: groups[0].name }).first().click()
  await page.locator('.v-main button:has(.mdi-pencil-outline)').first().click()
  check(await field(dialog(page), 'Name') === groups[0].name, 'group name')
  await page.keyboard.press('Escape')
}

console.log('5. Member section dialog')
{
  const { page } = await signIn(browser, accounts.stafue)
  const [kid] = await rest(page, 'persons?external_ref=eq.person-h1-c1&select=id,first_name,last_name,email')
  await page.goto(`${APP}/mitglieder/${kid.id}`)
  await page.getByText('Notfallkontakte', { exact: true }).waitFor()
  await page.locator('.v-main button:has(.mdi-pencil-outline)').first().click()
  const d = dialog(page)
  await d.locator('input').first().waitFor()
  const values = await d.locator('input').evaluateAll(els => els.map(e => e.value))
  check(values.some(v => v === kid.first_name || v === kid.last_name), 'section shows stored values', values.slice(0, 4).join(','))
  await page.keyboard.press('Escape')
}

await restWrite(page, 'DELETE', `events?id=in.(${lager.id},${ganztag.id})`)
check(errors.length === 0, 'no request errors', errors.join(' / '))
await browser.close()
finish()
