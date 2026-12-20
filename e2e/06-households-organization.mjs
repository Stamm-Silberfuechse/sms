// Households (assign, add persons, roles, leave) and organization settings (group kinds, fields, title).
import { chromium } from 'playwright'
import { accounts, APP, check, dialog, finish, rest, restWrite, shot, signIn } from './lib.mjs'

const browser = await chromium.launch()
const { page, errors } = await signIn(browser, accounts.stafue)

console.log('1. Households (the Haushalte tab)')
{
  const [kid] = await rest(page, 'persons?external_ref=eq.person-h1-c1&select=id,first_name')

  // the member page only shows the household
  await page.goto(`${APP}/mitglieder/${kid.id}`)
  await page.getByText('Notfallkontakte', { exact: true }).waitFor()
  check(await page.locator('.v-card-title:text-is("Haushalt")').count() === 1, 'one card "Haushalt" with the family')
  check(await page.getByRole('link', { name: 'Zum Haushalt' }).count() >= 1, 'link "Zum Haushalt"')
  check(await page.getByRole('button', { name: /Haushalt zuordnen|Person hinzufügen|Hier austragen|Eigener Haushalt/ }).count() === 0, 'no edit controls on the member page')
  await shot(page, 'household-card')

  // the tab: table, search, create
  await page.getByRole('link', { name: 'Zum Haushalt' }).first().click()
  await page.waitForURL(/\/mitglieder\/haushalte\/[0-9a-f-]+$/)
  check(await page.getByRole('tab', { name: 'Haushalte', selected: true }).count() === 1, 'the Haushalte tab is active on a household page')
  await page.getByText('Personen', { exact: true }).waitFor()
  await shot(page, 'household-page')

  await page.goto(`${APP}/mitglieder/haushalte`)
  await page.locator('tbody tr').first().waitFor({ timeout: 15_000 })
  await page.waitForTimeout(1000)
  check(await page.locator('tbody tr').count() > 5, 'table of households', String(await page.locator('tbody tr').count()))
  await page.getByPlaceholder('Suchen').fill('Hermighausen')
  await page.waitForTimeout(500)
  check(await page.locator('tbody tr').count() >= 1 && await page.locator('tbody tr:has-text("Hermighausen")').count() === await page.locator('tbody tr').count(), 'search finds households by member name')
  await page.getByPlaceholder('Suchen').fill('')
  await shot(page, 'households-tab')

  await page.getByRole('button', { name: 'Haushalt anlegen' }).click()
  await dialog(page).getByLabel('Bezeichnung').fill('E2E Haushalt Oma')
  await dialog(page).getByLabel('Ort').fill('Erlangen')
  await dialog(page).getByRole('button', { name: 'Anlegen' }).click()
  await page.waitForURL(/\/mitglieder\/haushalte\/[0-9a-f-]+$/, { timeout: 15_000 })
  await page.locator('.v-card-title:text-is("Personen")').waitFor()
  check(await page.getByRole('heading', { name: 'E2E Haushalt Oma' }).count() === 1, 'household created and opened')

  // add a guardian and a child, change a role, remove one
  const card = page.locator('.v-card:has(.v-card-title:text-is("Personen"))')
  async function add (name, search, role) {
    await card.getByRole('button', { name: 'Person hinzufügen' }).click()
    const d = dialog(page)
    await d.locator('.v-autocomplete .v-field').click()
    await page.keyboard.type(search)
    await page.locator('.v-overlay--active .v-list-item:has-text("' + name + '")').first().click()
    await d.locator('.v-select:has(label:text("Rolle")) .v-field').click()
    await page.locator('.v-overlay--active .v-list-item:has-text("' + role + '")').last().click()
    await d.getByRole('button', { name: 'Hinzufügen' }).click()
    await page.getByText('Zum Haushalt hinzugefügt').waitFor({ timeout: 10_000 })
    await card.locator('.v-list-item:has-text("' + name + '")').waitFor()
  }
  await add('Edelgard', 'Hermighausen', 'Erziehungsberechtigt')
  check((await card.locator('.v-list-item:has-text("Edelgard")').innerText()).includes('Erziehungsberechtigt'), 'guardian added to the household')
  await shot(page, 'household-persons')

  await card.locator('.v-list-item:has-text("Edelgard") button[aria-label="Mehr"]').click()
  // the menu opens with an animation; a click during it can go nowhere
  await page.locator('.v-overlay--active .v-list-item:has-text("Rolle: Erwachsen")').waitFor()
  await page.waitForTimeout(500)
  await page.locator('.v-overlay--active .v-list-item:has-text("Rolle: Erwachsen")').click()
  await page.getByText('Rolle geändert').waitFor({ timeout: 10_000 })
  check((await card.locator('.v-list-item:has-text("Edelgard")').innerText()).includes('Erwachsen'), 'role changed')

  // edit the address
  await page.getByRole('button', { name: 'Haushalt bearbeiten' }).click()
  await dialog(page).getByLabel('Telefon').fill('09131 123456')
  await dialog(page).getByRole('button', { name: 'Speichern' }).click()
  await page.getByText('Haushalt gespeichert').waitFor({ timeout: 10_000 })
  await page.getByText('09131 123456').waitFor()
  check(true, 'household data edited on the tab')

  await card.locator('.v-list-item:has-text("Edelgard") button[aria-label="Mehr"]').click()
  await page.locator('.v-overlay--active .v-list-item:has-text("Aus dem Haushalt nehmen")').click()
  await dialog(page).getByRole('button', { name: 'Entfernen' }).click()
  await page.getByText('Entfernt').first().waitFor({ timeout: 10_000 })
  await page.waitForTimeout(800)
  check(await card.locator('.v-list-item:has-text("Edelgard")').count() === 0, 'person removed from the household')
  const left = await rest(page, 'households?name=eq.E2E%20Haushalt%20Oma&select=id,household_members(role)')
  check(left.length === 1 && left[0].household_members.length === 0, 'the household stays without persons')

  // delete it
  await page.locator('.page-title button[aria-label="Mehr"]').click()
  await page.locator('.v-overlay--active .v-list-item:has-text("Haushalt löschen")').click()
  await dialog(page).getByRole('button', { name: 'Löschen' }).click()
  await page.waitForURL(/\/mitglieder\/haushalte$/, { timeout: 15_000 })
  check((await rest(page, 'households?name=eq.E2E%20Haushalt%20Oma&select=id')).length === 0, 'household deleted')
}

console.log('2. Organization settings')
{
  await page.goto(APP + '/verwaltung/organisation')
  await page.getByRole('tab', { name: 'Gruppenarten' }).click()
  await page.getByRole('button', { name: 'Gruppenart' }).click()
  await dialog(page).getByLabel('Name').fill('E2E Wichtel')
  await dialog(page).getByRole('button', { name: 'Speichern' }).click()
  await page.locator('.v-snackbar').getByText('Gespeichert').first().waitFor({ timeout: 10_000 })
  await page.locator('.v-list-item:has-text("E2E Wichtel")').waitFor()
  check(await page.getByRole('tab', { name: 'Gruppenarten', selected: true }).count() === 1, 'the page stays on its tab after saving')
  const [kind] = await rest(page, 'group_kinds?name=eq.E2E%20Wichtel&select=key')
  check(kind?.key === 'e2e_wichtel', 'group kind with a generated key', kind?.key)

  await page.getByRole('tab', { name: 'Felder' }).click()
  await page.locator('.field-section:has(h2:text-is("Gesundheit"))').getByRole('button', { name: 'Feld', exact: true }).click()
  const f = dialog(page)
  await f.getByLabel('Bezeichnung').fill('E2E Brille')
  await f.locator('.v-select:has(label:text("Art")) .v-field').click()
  await page.locator('.v-overlay--active .v-list-item:has-text("Ja/Nein")').click()
  await f.getByRole('button', { name: 'Speichern' }).click()
  await page.locator('.v-snackbar').getByText('Gespeichert').first().waitFor({ timeout: 10_000 })
  const [kid] = await rest(page, 'persons?external_ref=eq.person-h1-c1&select=id')
  await page.goto(`${APP}/mitglieder/${kid.id}`)
  await page.getByText('E2E Brille').waitFor({ timeout: 10_000 })
  check(true, 'new health field shows on member pages')
  await shot(page, 'organization-field')

  await page.goto(APP + '/verwaltung/organisation')
  const title = page.getByLabel('Titel der App')
  // wait until the form shows the stored values, else the "old" title would be empty
  await page.getByLabel('Name', { exact: true }).first().waitFor()
  await page.waitForFunction(() => [...document.querySelectorAll('input[type=text]')].some(i => i.value !== ''), null, { timeout: 15_000 }).catch(() => {})
  await page.waitForTimeout(500)
  // the title may be empty (then the app is called "SMS"); the name shows that the stored values are there
  const oldTitle = await title.inputValue()
  check((await page.getByLabel('Name', { exact: true }).inputValue()).length > 0, 'stored values loaded', oldTitle)
  await title.fill('E2E Testtitel')
  await page.getByRole('button', { name: 'Speichern' }).click()
  await page.locator('.v-snackbar').getByText('Gespeichert').first().waitFor({ timeout: 10_000 })
  await page.goto(APP + '/')
  await page.getByText('E2E Testtitel').waitFor({ timeout: 10_000 })
  check(true, 'app title changed for everyone in the organization')
  await page.goto(APP + '/verwaltung/organisation')
  await page.getByLabel('Titel der App').fill(oldTitle)
  await page.getByRole('button', { name: 'Speichern' }).click()
  await page.locator('.v-snackbar').getByText('Gespeichert').first().waitFor({ timeout: 10_000 })

  console.log('3. A calendar for a group')
  await page.goto(APP + '/verwaltung/organisation')
  await page.getByRole('tab', { name: 'Kalender' }).click()
  await page.getByRole('button', { name: 'Kalender' }).last().click()
  const c = dialog(page)
  await c.getByLabel('Name').fill('E2E Geheimkalender')
  await c.locator('.v-select:has(label:text-is("Gruppen")) .v-field').click()
  await page.locator('.v-overlay--active .v-list-item:has-text("Führungsrunde")').click()
  await page.keyboard.press('Escape')
  await c.locator('.v-select:has(label:text-is("Sichtbar für")) .v-field').click()
  await page.locator('.v-overlay--active .v-list-item:has-text("Nur die zugeordneten")').click()
  await c.getByRole('button', { name: 'Speichern' }).click()
  await page.locator('.v-snackbar').getByText('Gespeichert').first().waitFor({ timeout: 10_000 })
  await page.locator('.v-list-item:has-text("E2E Geheimkalender")').getByText('Nur für: Führungsrunde').waitFor()
  check(true, 'calendar saved with its group and visibility')
  const [cal] = await rest(page, 'calendars?name=eq.E2E%20Geheimkalender&select=id,visibility,calendar_groups(group_id)')
  check(cal?.visibility === 'groups' && cal.calendar_groups.length === 1, 'stored: visible for the assigned group only')
  const other = await signIn(browser, accounts.other)
  const seen = await rest(other.page, 'calendars?select=name')
  check(!seen.some(x => x.name === 'E2E Geheimkalender') && seen.some(x => x.name === 'Fahrten und Lager'), 'a parent does not see the restricted calendar, but the others')
  await other.page.context().close()
  await restWrite(page, 'DELETE', `calendars?id=eq.${cal.id}`)

  await page.setViewportSize({ width: 390, height: 844 })
  // the open tab is in the address (?tab=calendars): a reload stays there
  await page.reload()
  await page.getByRole('tab', { name: 'Kalender', selected: true }).waitFor()
  check(true, 'a reload keeps the open tab')
  await page.goto(APP + '/verwaltung/organisation')
  await page.getByLabel('Titel der App').waitFor()
  check(!(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1)), 'settings fit a phone')
  await shot(page, 'organization-mobile')
}

check(errors.length === 0, 'no request errors', errors.join(' / '))
await browser.close()
finish()
