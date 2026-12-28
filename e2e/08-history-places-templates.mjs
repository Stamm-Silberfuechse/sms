// Places on the map (event location, household address), registrations of past events with
// attendance, a child moving out into an own household with its history kept, mail templates
// (MJML) and photo zoom. Also checks the tighter page title on phones.
import { chromium } from 'playwright'
import { accounts, APP, check, dialog, finish, rest, restWrite, shot, signIn } from './lib.mjs'

const browser = await chromium.launch()
const { page, errors } = await signIn(browser, accounts.stafue)
const [org] = await rest(page, 'organizations?select=id&slug=eq.silberfuechse')
const [calendar] = await rest(page, 'calendars?select=id&registration_enabled=is.true&limit=1')

console.log('1. Event location with suggestions from OpenStreetMap')
{
  await page.goto(APP + '/kalender')
  await page.getByRole('button', { name: 'Neuer Termin' }).click()
  const d = dialog(page)
  await d.getByLabel('Titel').fill('E2E Stadtführung')
  await d.getByLabel('Beginn', { exact: true }).fill(new Date(Date.now() + 20 * 864e5).toLocaleDateString('de-DE'))
  await d.getByRole('combobox', { name: 'Ort' }).pressSequentially('Hauptmarkt 18 Nürnberg', { delay: 30 })
  const suggestion = page.locator('.v-overlay--active .v-list-item:has-text("Hauptmarkt")').first()
  await suggestion.waitFor({ timeout: 30_000 })
  await suggestion.click()
  await d.locator('.place-map .leaflet-marker-icon').waitFor({ timeout: 15_000 })
  check(true, 'picking a suggestion shows the place on a map')
  await shot(page, 'place-event-dialog')
  await d.getByRole('button', { name: 'Anlegen' }).click()
  await page.waitForURL(/\/termine\//, { timeout: 15_000 })
  await page.locator('.place-map .leaflet-marker-icon').waitFor({ timeout: 15_000 })
  check(await page.getByRole('button', { name: 'Route' }).count() === 1, 'the event page shows the map and a route button')
  const [e] = await rest(page, `events?select=location,location_lat,location_lon&title=eq.E2E Stadtführung`)
  check(e.location.includes('Hauptmarkt 18') && Math.abs(e.location_lat - 49.454) < 0.01, 'location text and coordinates are stored', JSON.stringify(e))
  await shot(page, 'place-event-page')
}

console.log('2. Past event: registrations stay, attendance is recorded')
{
  const [ev] = await restWrite(page, 'POST', 'events', {
    organization_id: org.id, calendar_id: calendar.id, title: 'E2E Altes Lager', registration: true,
    starts_at: new Date(Date.now() + 5 * 864e5).toISOString(),
  })
  const res = await page.evaluate(async ([slug]) => (await fetch(`/api/public/registrations/${slug}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      // a drawn signature is required (#143): strokes on a white canvas
      signature: (() => {
        const canvas = Object.assign(document.createElement('canvas'), { width: 400, height: 150 })
        const c = canvas.getContext('2d')
        c.fillStyle = '#fff'
        c.fillRect(0, 0, 400, 150)
        c.lineWidth = 4
        c.beginPath()
        c.moveTo(30, 90)
        for (let i = 1; i <= 20; i++) {
          c.lineTo(30 + i * 16, 70 + 30 * Math.sin(i / 2))
        }
        c.stroke()
        return canvas.toDataURL('image/png')
      })(),
      contact: { name: 'E2E Kontakt', email: 'sms-e2e-past@example.invalid', phone: '' }, consent: true, comment: '',
      participants: [{ first_name: 'Ole', last_name: 'E2E-Alt', birthday: '2014-02-02', diet: '', allergies: '', answers: {} },
        { first_name: 'Mia', last_name: 'E2E-Alt', birthday: '2016-06-06', diet: '', allergies: '', answers: {} }],
    }),
  })).status, [ev.registration_slug])
  check(res === 200, 'two participants registered', res)
  // the event took place in the past
  await restWrite(page, 'PATCH', `events?id=eq.${ev.id}`, { starts_at: new Date(Date.now() - 40 * 864e5).toISOString() })

  await page.goto(APP + '/kalender')
  await page.getByLabel('Vergangene Termine').check()
  const row = page.locator('[data-test=event-table] tbody tr:has(a):has-text("E2E Altes Lager")')
  await row.waitFor({ timeout: 15_000 })
  await row.getByText('2 Teilnehmende').waitFor({ timeout: 25_000 })
  check(true, 'past events show their participants in the list')
  await shot(page, 'past-events-list')

  await row.click()
  await page.getByText('Teilnahme', { exact: true }).waitFor({ timeout: 15_000 })
  check(await page.getByLabel('Link zur Anmeldung').count() === 0, 'no registration link any more')
  await page.getByRole('button', { name: 'Alle waren da' }).click()
  await page.getByText('2 von 2 waren da').waitFor({ timeout: 10_000 })
  // the box shows the new state once the database answered, so click and wait for the count instead of uncheck() (#107)
  await page.locator('tr:has-text("Mia E2E-Alt") input[type=checkbox]').first().click()
  await page.getByText('1 von 2 waren da').waitFor({ timeout: 10_000 })
  check(true, 'attendance: all at once, then one unchecked')
  await shot(page, 'past-event-attendance')
}

console.log('3. A child moves out into an own household; history stays')
let tom
{
  const [mama, kid] = await restWrite(page, 'POST', 'persons', [
    { organization_id: org.id, first_name: 'Mama', last_name: 'E2E-Haus', mobile: '0151 123', birthday: null },
    { organization_id: org.id, first_name: 'Tom', last_name: 'E2E-Haus', mobile: null, birthday: '2006-04-01' },
  ])
  tom = kid
  const [household] = await restWrite(page, 'POST', 'households', { organization_id: org.id, name: 'Familie E2E-Haus', city: 'Nürnberg' })
  await restWrite(page, 'POST', 'household_members', [
    { organization_id: org.id, household_id: household.id, person_id: mama.id, role: 'guardian' },
    { organization_id: org.id, household_id: household.id, person_id: kid.id, role: 'child' },
  ])
  const [group] = await rest(page, `groups?select=id,name&organization_id=eq.${org.id}&kind=eq.sippe&limit=1`)
  await restWrite(page, 'POST', 'group_memberships', { organization_id: org.id, group_id: group.id, person_id: kid.id })

  // the family's address, found on the map
  await page.goto(`${APP}/mitglieder/haushalte/${household.id}`)
  await page.getByRole('button', { name: 'Haushalt bearbeiten' }).click()
  const d = dialog(page)
  await d.getByRole('combobox', { name: 'Adresse suchen' }).pressSequentially('Hauptmarkt 18 Nürnberg', { delay: 30 })
  await page.locator('.v-overlay--active .v-list-item:has-text("Hauptmarkt")').first().click()
  check(await d.getByLabel('PLZ').inputValue() === '90403', 'the address fields are filled in')
  await d.getByRole('button', { name: 'Speichern' }).click()
  await page.locator('.place-map .leaflet-marker-icon').waitFor({ timeout: 15_000 })
  check(true, 'the household card shows its map')
  await shot(page, 'household-map')

  // moving out is done on the household page
  await page.getByText('Tom').first().waitFor()
  await page.locator(`.v-list-item:has-text("${kid.first_name}") button[aria-label="Mehr"]`).click()
  await page.locator('.v-overlay--active .v-list-item:has-text("Eigenen Haushalt anlegen")').click()
  await dialog(page).getByRole('button', { name: 'Eigenen Haushalt anlegen' }).click()
  await page.getByText('hat jetzt einen eigenen Haushalt').waitFor({ timeout: 10_000 })
  await page.goto(`${APP}/mitglieder/${kid.id}`)
  await page.getByText('Eigener Haushalt (aus der Familie ausgezogen)').waitFor({ timeout: 10_000 })
  check(await page.getByText(`Eintritt in ${group.name}`).count() === 1, 'the history keeps the group')
  check(await page.locator('.v-sheet:has-text("Tom E2E-Haus")').getByText('Hauptmarkt 18').count() > 0, 'the own household has the family address')
  const contacts = await rest(page, `emergency_contacts?select=name,phone&person_id=eq.${kid.id}`)
  check(contacts.length === 1 && contacts[0].phone === '0151 123', 'the mother is an emergency contact')
  await shot(page, 'person-history')
}

console.log('4. Mail templates (MJML)')
{
  await page.goto(APP + '/verwaltung')
  await page.getByText('Mailvorlagen').click()
  await page.getByText('Eingebaute Vorlage').waitFor({ timeout: 15_000 })
  await page.locator('.thumb iframe').first().waitFor({ timeout: 15_000 })
  await page.getByRole('link', { name: 'Kopieren und anpassen' }).click()
  await page.getByLabel('Name').fill('E2E Vorlage')
  // change the footer in the code
  await page.locator('.cm-content').click()
  await page.keyboard.press('Control+End')
  await page.keyboard.type('\n<!-- E2E -->')
  const frame = page.frameLocator('.preview-frame iframe')
  await frame.getByText('Pfingstlager').first().waitFor({ timeout: 15_000 })
  check(true, 'the preview shows a sample mail')
  await page.getByLabel('Standardvorlage').check()
  await page.getByRole('button', { name: 'Speichern' }).click()
  await page.getByText('Gespeichert', { exact: true }).waitFor({ timeout: 10_000 })
  await shot(page, 'mail-template-editor')

  // a broken template: the error points at its line
  await page.locator('.cm-content').click()
  await page.keyboard.press('Control+a')
  await page.keyboard.insertText('<mjml>\n<mj-body>\n<mj-kaputt></mj-kaputt>\n</mj-body>\n</mjml>')
  await page.getByText('Zeile 3:').waitFor({ timeout: 15_000 })
  check(true, 'errors name the line')
  await page.keyboard.press('Control+z')
  await page.getByText('Zeile 3:').waitFor({ state: 'detached', timeout: 15_000 })

  // mails use it
  const [mail] = await restWrite(page, 'POST', 'mails', {
    organization_id: org.id, sender: 'sms', subject: 'E2E Vorlagentest', body_html: '<p>Hallo E2E</p>', status: 'draft',
  })
  await page.goto(`${APP}/mails/${mail.id}`)
  await page.getByLabel('Vorlage').waitFor({ timeout: 15_000 })
  check((await page.locator('.v-select:has(label:text("Vorlage")) .v-select__selection').innerText()).includes('Standard (E2E Vorlage)'),
    'the mail editor offers the templates, the new default first')
  const preview = await page.evaluate(async id => {
    const key = Object.keys(localStorage).find(k => k.startsWith('oidc.user:'))
    const token = JSON.parse(localStorage.getItem(key)).access_token
    return (await (await fetch(`/api/mails/${id}/preview`, { headers: { authorization: `Bearer ${token}` } })).json()).html
  }, mail.id)
  check(preview.includes('Hallo E2E') && preview.includes('<!-- E2E -->') === false && /<table/i.test(preview), 'the preview is MJML output with the mail text')

  await page.goto(APP + '/verwaltung/mailvorlagen')
  await page.locator('.v-card:has-text("E2E Vorlage")').getByRole('button', { name: 'Mehr' }).click()
  await page.locator('.v-overlay--active .v-list-item:has-text("Löschen")').click()
  await dialog(page).getByRole('button', { name: 'Löschen' }).click()
  await page.getByText('Vorlage gelöscht').waitFor({ timeout: 10_000 })
  check(await page.locator('.v-card:has-text("Eingebaute Vorlage")').getByText('Standard').count() === 1, 'without own default the built-in one is the default again')
}

console.log('5. Photos: zoom in the grid and in the full view')
{
  const galleries = await rest(page, 'galleries?select=id,gallery_photos(count)&order=created_at.desc')
  const gallery = galleries.find(g => g.gallery_photos[0].count > 0)
  if (gallery) {
    await page.goto(`${APP}/fotos/${gallery.id}`)
    const tile = page.locator(':is(.photo-grid, .wall) .tile').first()
    await tile.waitFor({ timeout: 15_000 })
    // zoom belongs to the square grid; the default view is the justified wall
    await page.getByRole('button', { name: 'Raster' }).click()
    const before = (await tile.boundingBox()).width
    await page.getByRole('button', { name: 'Größere Vorschaubilder' }).click()
    await page.waitForTimeout(300)
    check((await tile.boundingBox()).width > before, 'bigger tiles', `${before} -> ${(await tile.boundingBox()).width}`)
    await page.getByRole('button', { name: 'Kleinere Vorschaubilder' }).click()
    await tile.click()
    const img = page.locator('.zoomable img')
    await img.waitFor({ timeout: 10_000 })
    await page.getByRole('button', { name: 'Vergrößern' }).click()
    await page.waitForTimeout(300)
    check((await img.evaluate(el => el.style.transform)).includes('scale(1.5)'), 'the photo zooms')
    await page.mouse.move(700, 500)
    await page.mouse.wheel(0, -400)
    await page.waitForTimeout(300)
    const scale = Number((await img.evaluate(el => el.style.transform)).match(/scale\(([\d.]+)\)/)[1])
    check(scale > 1.5, 'the wheel zooms further', scale)
    await shot(page, 'photo-zoom')
    await page.keyboard.press('Escape')
  } else {
    check(true, 'no gallery with photos to zoom (skipped)')
  }
}

// the title (or the arrow icon) starts where the cards below start
async function checkTitleAlignment (url, selector, label) {
  await page.goto(url)
  await page.locator('.v-card').first().waitFor({ timeout: 15_000 })
  const left = await page.locator(selector).first().evaluate(el => el.getBoundingClientRect().left)
  const cardLeft = await page.locator('.v-main .v-card').first().evaluate(el => el.getBoundingClientRect().left)
  check(Math.abs(left - cardLeft) <= 1.5, `title aligned with the cards: ${label}`, `${left.toFixed(1)} vs ${cardLeft.toFixed(1)}`)
}

console.log('6. Phones: a compact title and welcome')
{
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto(`${APP}/mitglieder/${tom.id}`)
  const title = page.locator('.page-title')
  await title.waitFor({ timeout: 15_000 })
  const box = await title.boundingBox()
  const margin = await title.evaluate(el => getComputedStyle(el).marginBottom)
  check(box.height <= 44 && margin === '12px', 'title: one compact row on a phone', `${box.height}px, margin ${margin}`)
  await shot(page, 'title-mobile')
  await page.setViewportSize({ width: 1400, height: 1000 })
  await checkTitleAlignment(`${APP}/mitglieder/${tom.id}`, '.page-title__back .v-icon', 'with a back arrow, desktop')
  await checkTitleAlignment(APP + '/kalender', '.page-title h1', 'without a back arrow, desktop')
  await page.setViewportSize({ width: 390, height: 844 })
  await checkTitleAlignment(`${APP}/mitglieder/${tom.id}`, '.page-title__back .v-icon', 'with a back arrow, phone')
  await checkTitleAlignment(APP + '/kalender', '.page-title h1', 'without a back arrow, phone')
  await page.goto(APP + '/')
  await page.getByText('Willkommen beim').waitFor()
  await shot(page, 'home-mobile')
}

check(errors.length === 0, 'no request errors', errors.join(' / '))
await browser.close()
finish()
