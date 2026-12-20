// Attendance at recurring Gruppenstunden: ticking on the day itself, the table over a whole series,
// the leaders see how often a member came, the family doesn't.
import { chromium } from 'playwright'
import { accounts, APP, check, finish, rest, restWrite, shot, signIn } from './lib.mjs'

const browser = await chromium.launch()
const { page, errors } = await signIn(browser, accounts.fr)

console.log('1. Series table')
{
  const [past] = await rest(page, 'events?series_id=not.is.null&title=like.Gruppenstunde*&starts_at=lt.' + new Date().toISOString() + '&order=starts_at.desc&limit=1&select=id,series_id,title')
  await page.goto(`${APP}/termine/${past.id}`)
  await page.getByRole('link', { name: 'Alle Termine der Reihe' }).click()
  await page.waitForURL(/\/reihe\/.+\/anwesenheit/)
  await page.locator('table.grid tbody tr').first().waitFor({ timeout: 15_000 })
  const dates = await page.locator('table.grid thead th.date').count()
  check(dates >= 5, 'the table lists the dates of the series', `${dates}`)
  check((await page.locator('table.grid tbody tr').count()) > 3, 'and the members of its group')
  await shot(page, 'series-attendance')

  // tick one empty cell, check the database, untick again
  const box = label => page.locator(`table.grid td.cell:has(input[aria-label="${label}"]) .v-selection-control__input`)
  const label = await page.locator('table.grid td.cell input:not(:checked)').first().getAttribute('aria-label')
  await box(label).click()
  await page.waitForTimeout(700)
  check(await page.locator(`table.grid input[aria-label="${label}"]`).isChecked(), 'a click ticks the cell', label ?? '')
  const ids = (await rest(page, `events?series_id=eq.${past.series_id}&select=id`)).map(e => e.id).join(',')
  const rows = await rest(page, `event_attendance?event_id=in.(${ids})&select=person_id`)
  check(rows.length > 0, 'stored in event_attendance')
  await box(label).click()
  await page.waitForTimeout(700)
  check(!(await page.locator(`table.grid input[aria-label="${label}"]`).isChecked()), 'and unticks again')

  await page.setViewportSize({ width: 390, height: 844 })
  await page.reload()
  await page.locator('table.grid tbody tr').first().waitFor({ timeout: 15_000 })
  check(!(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1)), 'the table scrolls inside its card on a phone')
  await shot(page, 'series-attendance-mobile')
  await page.setViewportSize({ width: 1400, height: 1000 })
}

console.log('2. Ticking on the day; the count is for the leaders only')
{
  const [{ id: org }] = await rest(page, 'organizations?select=id')
  const [group] = await rest(page, 'groups?kind=eq.meute&select=id&limit=1')
  const [kid] = await rest(page, 'persons?external_ref=eq.person-h1-c1&select=id')
  const [event] = await restWrite(page, 'POST', 'events', [{ organization_id: org, title: 'E2E Gruppenstunde heute', starts_at: new Date(Date.now() + 5 * 60_000).toISOString() }])
  await restWrite(page, 'POST', 'event_groups', [{ organization_id: org, event_id: event.id, group_id: group.id }])
  await page.goto(`${APP}/termine/${event.id}`)
  await page.getByText('Teilnahme', { exact: true }).waitFor({ timeout: 15_000 })
  check(true, 'the attendance card is there on the day of the event')
  await restWrite(page, 'POST', 'event_attendance', [{ organization_id: org, event_id: event.id, person_id: kid.id, attended: true }])

  await page.setViewportSize({ width: 1280, height: 900 })
  await page.goto(`${APP}/mitglieder/${kid.id}`)
  await page.getByText('Dabei gewesen', { exact: true }).waitFor({ timeout: 15_000 })
  check((await page.locator('.v-card:has(.v-card-title:text-is("Dabei gewesen"))').innerText()).includes('E2E Gruppenstunde heute'), 'the Stammesführung sees on the member page how often the child came')
  await shot(page, 'person-attendance')

  const parent = await signIn(browser, accounts.parent)
  await parent.page.goto(`${APP}/mitglieder/${kid.id}`)
  await parent.page.getByText('Notfallkontakte', { exact: true }).waitFor({ timeout: 15_000 })
  await parent.page.waitForTimeout(1000)
  check(await parent.page.getByText('Dabei gewesen', { exact: true }).count() === 0, 'the family does not see how often the child came')
  check((await rest(parent.page, `event_attendance?person_id=eq.${kid.id}&select=event_id`)).length === 0, 'and the database gives the family no attendance')
  check(parent.errors.length === 0, 'no request errors (parent)', parent.errors.join(' / '))
  await parent.page.context().close()
}

check(errors.length === 0, 'no request errors', errors.join(' / '))
await browser.close()
finish()
