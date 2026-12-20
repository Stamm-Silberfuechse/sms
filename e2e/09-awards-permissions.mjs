// Versions in the settings, roles as a read/write matrix, Halstücher (awarding on the member page
// and at an event), attendance of an event without registration, and the family's own history.
import { chromium } from 'playwright'
import { accounts, APP, check, dialog, finish, rest, restWrite, shot, signIn } from './lib.mjs'

const browser = await chromium.launch()
const { page, errors } = await signIn(browser, accounts.stafue)
const [org] = await rest(page, 'organizations?select=id&slug=eq.silberfuechse')
const [kid] = await rest(page, 'persons?external_ref=eq.person-h1-c1&select=id,first_name,last_name,group_memberships(group_id)')

console.log('1. Versions of app, server and database')
{
  await page.goto(APP + '/einstellungen')
  const card = page.locator('.v-card:has-text("Über diese Installation")')
  await card.getByText(/^Server \d{4}\.\d{1,2}\.\d{1,2}\+\d+$/).waitFor({ timeout: 15_000 })
  check(await card.getByText(/^App \d{4}\.\d{1,2}\.\d{1,2}\+\d+$/).count() === 1, 'app version: date + iteration of the day')
  check(await card.getByText('sms-dev').count() === 1 && await card.getByText('Entwicklung').count() === 1, 'installation name and stage')
  check(await card.getByText(/^\d{4}_/).count() === 1, 'database: last migration')
  await shot(page, 'settings-versions')
}

console.log('2. Roles: read and write per area')
{
  // the Stammesführung may not change the Kassenwart role (#251): the administration does
  const { page } = await signIn(browser, accounts.admin)
  await page.goto(APP + '/verwaltung/organisation')
  await page.getByRole('tab', { name: 'Rollen' }).click()
  const row = page.locator('.v-list-item:has-text("Kassenwart")')
  check((await row.textContent()).includes('Bankverbindung: bearbeiten'), 'the role list summarizes the permissions')
  await row.getByRole('button', { name: 'Rolle bearbeiten' }).click()
  const d = dialog(page)
  check(await d.getByLabel('Bankverbindung lesen').isChecked() && await d.getByLabel('Bankverbindung lesen').isDisabled(),
    'writing includes reading (checked and locked)')
  await d.getByLabel('Auszeichnungen lesen').check()
  await shot(page, 'role-matrix')
  await d.getByRole('button', { name: 'Speichern' }).click()
  await page.getByText('Gespeichert', { exact: true }).waitFor({ timeout: 10_000 })
  const [role] = await rest(page, 'roles?select=permissions&key=eq.kassenwart')
  check(role.permissions.includes('awards.read') && role.permissions.includes('bank.write'), 'stored', role.permissions.join(','))
  // back as it was
  await row.getByRole('button', { name: 'Rolle bearbeiten' }).click()
  await dialog(page).getByLabel('Auszeichnungen lesen').uncheck()
  await dialog(page).getByRole('button', { name: 'Speichern' }).click()
  await page.getByText('Gespeichert', { exact: true }).last().waitFor({ timeout: 10_000 })
  await page.context().close()
}

console.log('3. Halstuch on the member page')
{
  await page.goto(`${APP}/mitglieder/${kid.id}`)
  const card = page.locator('.v-card:has(.v-card-title:text-is("Auszeichnungen"))')
  await card.waitFor({ timeout: 15_000 })
  await card.getByRole('button', { name: 'Verleihen' }).click()
  const d = dialog(page)
  await d.locator('.v-select:has(label:text("Stufe")) .v-field').click()
  await page.locator('.v-overlay--active .v-list-item:has-text("Jungwolf")').click()
  await d.getByRole('button', { name: 'Verleihen' }).click()
  await page.getByText('Jungwolf verliehen').waitFor({ timeout: 10_000 })
  await card.locator('.text-title-large:text-is("Jungwolf")').waitFor({ timeout: 10_000 })
  check(true, 'the current Halstuch is shown big')
  await page.locator('.v-card:has-text("Verlauf")').getByText('Jungwolf (Oranges Halstuch)').waitFor({ timeout: 10_000 })
  check(true, 'and in the history')
  await shot(page, 'member-halstuch')
}

console.log('3b. A pin award for years (#107)')
{
  await restWrite(page, 'POST', 'award_tracks', { organization_id: org.id, key: 'e2e_musik', name: 'E2E Musikverein', color: 'pal-red', kind: 'nadel', sort: 99 })
  await restWrite(page, 'POST', 'award_stages', { organization_id: org.id, key: 'e2e_gold', track: 'e2e_musik', name: 'E2E Goldnadel', badge_color: 'pal-gold', years: 20, sort: 9901 })
  await page.goto(`${APP}/mitglieder/${kid.id}`)
  const card = page.locator('.v-card:has(.v-card-title:text-is("Auszeichnungen"))')
  await card.getByText('E2E Goldnadel').waitFor({ timeout: 15_000 })
  check(await card.locator('svg.pin').count() === 1, 'a pin is drawn as a pin, the Halstuch stays a Halstuch')
  await shot(page, 'member-pin-award')
  await page.goto(`${APP}/verwaltung/organisation?tab=awards`)
  await page.getByText('nach 20 Jahren').waitFor({ timeout: 15_000 })
  check(true, 'the organization page lists the stage with its years')
  await restWrite(page, 'DELETE', 'award_tracks?key=eq.e2e_musik')
}

console.log('4. Attendance of a group meeting, and awarding at the event')
let event
{
  ;[event] = await restWrite(page, 'POST', 'events', {
    organization_id: org.id, title: 'E2E Meutenstunde', starts_at: new Date(Date.now() - 2 * 864e5).toISOString(), awards_enabled: true,
  })
  await restWrite(page, 'POST', 'event_groups', { organization_id: org.id, event_id: event.id, group_id: kid.group_memberships[0].group_id })
  await page.goto(`${APP}/termine/${event.id}`)
  const attendance = page.locator('.v-card:has(.v-card-title:text-is("Teilnahme"))')
  await attendance.getByLabel(`${kid.first_name} ${kid.last_name} war da`).waitFor({ timeout: 15_000 })
  const n = await attendance.locator('.v-list-item').count()
  check(n > 1, 'the members of the event\'s group are listed', n)
  await attendance.getByLabel(`${kid.first_name} ${kid.last_name} war da`).check()
  await attendance.getByText(/^1 von \d+ waren da$/).waitFor({ timeout: 10_000 })
  check(true, 'ticked')

  const awards = page.locator('.v-card:has(.v-card-title:text-is("Auszeichnungen"))')
  await awards.getByRole('button', { name: 'Verleihen' }).click()
  const d = dialog(page)
  await d.locator('.v-autocomplete:has(label:text("Wer?")) .v-field').click()
  await page.locator(`.v-overlay--active .v-list-item:has-text("${kid.first_name} ${kid.last_name}")`).click()
  await page.keyboard.press('Escape')
  await d.locator('.v-select:has(label:text("Stufe")) .v-field').click()
  await page.locator('.v-overlay--active .v-list-item:has-text("Sternwolf")').click()
  await d.getByRole('button', { name: 'Verleihen' }).click()
  await awards.getByText(`${kid.first_name} ${kid.last_name}`).waitFor({ timeout: 10_000 })
  check(true, 'Sternwolf awarded at the event')
  await shot(page, 'event-attendance-awards')
}

console.log('5. The parent sees the family\'s history')
{
  const parent = await signIn(browser, accounts.parent, { width: 390, height: 844 })
  const pg = parent.page
  await pg.goto(APP + '/verlauf')
  await pg.getByRole('tab', { name: kid.first_name }).click()
  await pg.locator('.text-title-large:text-is("Sternwolf")').waitFor({ timeout: 15_000 })
  check(await pg.getByText('Dabei: E2E Meutenstunde').count() === 0, 'attendance is not in the family\'s history (leaders only)')
  await pg.getByText('Sternwolf (Oranges Halstuch) · E2E Meutenstunde').first().waitFor({ timeout: 10_000 }).catch(() => {})
  const withEvent = await pg.getByText('Sternwolf (Oranges Halstuch) · E2E Meutenstunde').count()
  check(withEvent >= 1, 'the Halstuch with its event', `${withEvent}`)
  check(await pg.getByRole('button', { name: 'Verleihen' }).count() === 0, 'parents award nothing')
  check(!(await pg.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1)), 'fits a phone')
  await shot(pg, 'family-history-mobile')
  await pg.goto(`${APP}/termine/${event.id}`)
  await pg.getByText('E2E Meutenstunde').first().waitFor({ timeout: 15_000 })
  await pg.waitForTimeout(800)
  check(await pg.locator('.v-card-title:text-is("Teilnahme")').count() === 0, 'the event page shows the parent no attendance')
  check((await rest(pg, `event_attendance?event_id=eq.${event.id}&select=person_id`)).length === 0, 'and the database gives none')
  check(parent.errors.length === 0, 'no request errors (parent)', parent.errors.join(' / '))
}

check(errors.length === 0, 'no request errors', errors.join(' / '))
await browser.close()
finish()
