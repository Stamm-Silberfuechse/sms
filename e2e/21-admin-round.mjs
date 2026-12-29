// Admin round: the file overview loads, the color palette (light and dark) is used by color fields, the Felder tab,
// Halstücher only at chosen events, the report and photos order on events and Chronik entries, and the activity log.
import { chromium } from 'playwright'
import { accounts, APP, check, dialog, finish, rest, restWrite, shot, signIn } from './lib.mjs'

const browser = await chromium.launch()
const { page, errors } = await signIn(browser, accounts.stafue)
const [org] = await rest(page, 'organizations?select=id&slug=eq.silberfuechse')
const themeVar = (p, name) => p.evaluate(n => getComputedStyle(document.querySelector('.v-application')).getPropertyValue(`--v-theme-${n}`).trim(), name)

console.log('1. Verwaltung → Dateien')
{
  await page.goto(APP + '/verwaltung/dateien')
  await page.getByText('Profilbilder').first().waitFor({ timeout: 15_000 })
  await page.waitForTimeout(500)
  check(await page.locator('.v-snackbar .text-error, .v-snackbar--active:has-text("Fehler")').count() === 0
    && !(await page.locator('.v-snackbar--active').allInnerTexts()).some(t => /aggregate|Fehler/i.test(t)), 'the file overview loads without an error')
  await shot(page, 'files')
}

console.log('2. Color palette')
let colorKey
{
  await page.goto(APP + '/verwaltung/organisation?tab=colors')
  await page.getByRole('tab', { name: 'Farben', selected: true }).waitFor({ timeout: 15_000 })
  check(await page.locator('.swatches').count() > 3, 'the palette lists the colors used so far')
  await page.getByRole('button', { name: 'Farbe', exact: true }).click()
  const d = dialog(page)
  await d.getByLabel('Name').fill('E2E Waldgrün')
  await d.getByRole('combobox', { name: 'Helles Design' }).fill('#2E7D32')
  await d.getByRole('combobox', { name: 'Dunkles Design' }).fill('#A5D6A7')
  await d.getByLabel('Name').click()
  await shot(page, 'color-dialog')
  await d.getByRole('button', { name: 'Speichern' }).click()
  await page.getByText('Gespeichert').first().waitFor({ timeout: 10_000 })
  const [color] = await rest(page, `organization_colors?organization_id=eq.${org.id}&name=eq.E2E%20Waldgr%C3%BCn&select=key,light,dark`)
  check(color?.light === '#2E7D32' && color?.dark === '#A5D6A7', 'color stored with its light and dark value', JSON.stringify(color))
  colorKey = `pal-${color?.key}`
  await page.locator('.v-list-item:has-text("E2E Waldgrün")').waitFor()
  await shot(page, 'colors')

  await page.getByRole('tab', { name: 'Gruppenarten' }).click()
  await page.getByRole('button', { name: 'Gruppenart' }).click()
  const k = dialog(page)
  await k.getByLabel('Name').fill('E2E Farbenart')
  await k.locator('.v-autocomplete:has(label:text-is("Farbe")) .v-field').click()
  await page.keyboard.type('E2E Wald')
  await page.locator('.v-overlay--active .v-list-item:has-text("E2E Waldgrün")').click()
  await k.getByRole('button', { name: 'Speichern' }).click()
  await page.getByText('Gespeichert').first().waitFor({ timeout: 10_000 })
  const [kind] = await rest(page, `group_kinds?organization_id=eq.${org.id}&name=eq.E2E%20Farbenart&select=color`)
  check(kind?.color === colorKey, 'a color field stores the palette color', kind?.color)
  check(await themeVar(page, colorKey) === '46,125,50', 'the palette color is a theme color (light)', await themeVar(page, colorKey))

  await page.evaluate(() => localStorage.setItem('sms-theme', 'dark'))
  await page.reload()
  await page.locator('.v-list-item:has-text("E2E Farbenart")').waitFor({ timeout: 15_000 })
  check(await themeVar(page, colorKey) === '165,214,167', 'and uses its dark value in dark mode', await themeVar(page, colorKey))
  await shot(page, 'kinds-dark')
  await page.evaluate(() => localStorage.removeItem('sms-theme'))
  await page.reload()
}

console.log('3. The Felder tab')
{
  await page.getByRole('tab', { name: 'Felder' }).click()
  const heading = page.locator('.field-section h2:text-is("Gesundheit")')
  await heading.waitFor()
  await page.waitForTimeout(500)
  const [h, card] = await Promise.all([heading.boundingBox(), page.locator('.field-section').first().boundingBox()])
  check(h.x - card.x >= 12, 'section headings are indented like the list', `${Math.round(h.x - card.x)} px`)
  await shot(page, 'fields-tab')
}

console.log('4. Halstücher only at chosen events; report before photos')
let event
{
  ;[event] = await restWrite(page, 'POST', 'events', {
    organization_id: org.id, title: 'E2E Lagerfeuer', starts_at: new Date(Date.now() - 3 * 864e5).toISOString(),
  })
  await page.goto(`${APP}/termine/${event.id}`)
  await page.getByRole('button', { name: 'Fahrtenbericht schreiben' }).waitFor({ timeout: 15_000 })
  check(await page.locator('.v-card-title:text-is("Auszeichnungen")').count() === 0, 'no Halstücher card by default')
  check(await page.locator('.v-card-title:text-is("Fahrtenbericht")').count() === 0, 'no empty report card')

  await page.getByRole('button', { name: 'Bearbeiten' }).click()
  const d = dialog(page)
  await d.locator('.v-switch:has-text("Auszeichnungen werden bei diesem Termin verliehen") .v-selection-control').click()
  await d.getByRole('button', { name: 'Speichern' }).click()
  await page.locator('.v-card-title:text-is("Auszeichnungen")').waitFor({ timeout: 15_000 })
  check(true, 'switched on in the edit dialog: the Halstücher card appears')
  const [stored] = await rest(page, `events?id=eq.${event.id}&select=awards_enabled`)
  check(stored?.awards_enabled === true, 'stored on the event')
  await page.getByRole('button', { name: 'Bearbeiten' }).click()
  check(await dialog(page).getByLabel('Auszeichnungen werden bei diesem Termin verliehen').isChecked(), 'the dialog shows it switched on')
  await page.keyboard.press('Escape')

  await restWrite(page, 'POST', 'rpc/save_event_report', { event: event.id, html: '<p>E2E Bericht vom Feuer</p>', author_person: null, author_name: 'E2E', is_public: false })
  await page.reload()
  await page.getByText('E2E Bericht vom Feuer').waitFor({ timeout: 15_000 })
  const titles = await page.locator('.v-card-title').allInnerTexts()
  check(titles.includes('Fahrtenbericht') && titles.indexOf('Fotos') === titles.indexOf('Fahrtenbericht') + 1,
    'the photos come right after the report', titles.join(' | '))
  await shot(page, 'event-report-photos')

  const [gallery] = await restWrite(page, 'POST', 'galleries', { organization_id: org.id, event_id: event.id, title: 'E2E Lagerfeuer' })
  await page.goto(`${APP}/fotos/${gallery.id}`)
  await page.getByText('E2E Bericht vom Feuer').waitFor({ timeout: 15_000 })
  check(await page.getByRole('button', { name: 'Bericht bearbeiten' }).count() === 1, 'the Chronik entry lets the Stammesführung edit the report')
  await restWrite(page, 'POST', 'rpc/save_event_report', { event: event.id, html: '', author_person: null, author_name: '', is_public: false })
  await page.reload()
  await page.getByRole('button', { name: 'Fahrtenbericht schreiben' }).waitFor({ timeout: 15_000 })
  check(await page.locator('.v-card-title:text-is("Fahrtenbericht")').count() === 0, 'without a report: no card, a button to write one')
  await restWrite(page, 'DELETE', `galleries?id=eq.${gallery.id}`)
}

console.log('5. Activity log')
{
  await page.goto(APP + '/verwaltung/protokoll')
  await page.waitForURL(/kein-zugriff/, { timeout: 15_000 })
  check(true, 'the Stammesführung has no log (Administration only)')

  const admin = await signIn(browser, accounts.admin)
  const p = admin.page
  await p.goto(APP + '/verwaltung')
  await p.getByText('Protokoll').first().waitFor({ timeout: 15_000 })
  await p.goto(APP + '/verwaltung/protokoll')
  await p.getByPlaceholder('Suchen (Name, Titel, Wert)').fill('E2E Farbenart')
  const row = p.locator('tr:has-text("E2E Farbenart")').first()
  await row.waitFor({ timeout: 15_000 })
  const text = await row.innerText()
  check(text.includes('Stefan Stafü') && text.includes('angelegt') && text.includes('Gruppenart'), 'the new group kind is logged with who did it', text.replace(/\s+/g, ' '))
  await row.locator('td').last().locator('button').click()
  await p.getByText('E2E Farbenart').nth(1).waitFor()
  check(await p.locator('.changes').count() === 1, 'expanding shows the stored values')
  await shot(p, 'log')

  await p.getByPlaceholder('Suchen (Name, Titel, Wert)').fill('E2E Lagerfeuer')
  await p.locator('tr:has-text("Halstuchverleihung"), tr:has-text("awards_enabled")').first().waitFor({ timeout: 15_000 }).catch(() => {})
  await p.locator('tr:has-text("E2E Lagerfeuer")').first().waitFor({ timeout: 15_000 })
  check(await p.locator('tr:has-text("E2E Lagerfeuer"):has-text("geändert")').count() > 0, 'the event change is logged')

  await p.setViewportSize({ width: 390, height: 844 })
  await p.reload()
  await p.getByPlaceholder('Suchen (Name, Titel, Wert)').waitFor()
  await p.waitForTimeout(800)
  check(!(await p.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1)), 'the log fits a phone')
  await shot(p, 'log-mobile')
  check(admin.errors.length === 0, 'no request errors (admin)', admin.errors.join(' / '))
  await p.context().close()
}

console.log('6. Logins as a table')
{
  await page.setViewportSize({ width: 1400, height: 900 })
  await page.goto(APP + '/verwaltung/zugaenge')
  const self = page.locator(`tr:has-text("${accounts.stafue.email}")`)
  await self.waitFor({ timeout: 20_000 })
  check(await page.locator('th:has-text("Letzte Anmeldung")').count() === 1, 'the table has a column for the last sign-in')
  await page.getByPlaceholder('Suchen (Name, E-Mail, Mitglied)').fill('Olga')
  await page.waitForTimeout(300)
  check(await page.locator('tbody tr:has-text("Olga Anderer")').count() === 1 && await self.count() === 0, 'searching filters the rows')
  await page.getByPlaceholder('Suchen (Name, E-Mail, Mitglied)').fill('')
  await page.getByRole('button', { name: 'Spalten' }).click()
  await page.locator('.v-overlay--active .v-list-item:has-text("Registriert")').click()
  await page.keyboard.press('Escape')
  check(await page.locator('th:has-text("Registriert")').count() === 1, 'columns can be switched on')
  await page.getByRole('button', { name: 'Spalten' }).click()
  await page.locator('.v-overlay--active .v-list-item:has-text("Registriert")').click()
  await page.keyboard.press('Escape')
  await self.locator('td').last().locator('button').click()
  await page.locator('.details').getByText('Registriert').waitFor()
  check(true, 'a row expands to its details')
  await shot(page, 'logins-table')
}

check(errors.length === 0, 'no request errors', errors.join(' / '))
await browser.close()
finish()
