// Recurring events, photos (upload, review, publish, public page), avatars, photo consent.
import fs from 'node:fs'
import { chromium } from 'playwright'
import { accessToken, accounts, APP, check, dialog, finish, rest, restWrite, shot, signIn } from './lib.mjs'

fs.mkdirSync('/w/photos', { recursive: true })

// JPEG test photos drawn in the browser; one gets an EXIF DateTimeOriginal
async function makePhotos (page) {
  for (const [i, color] of ['#2e7d32', '#1565c0', '#c62828'].entries()) {
    const b64 = await page.evaluate(([color, i]) => {
      const c = document.createElement('canvas')
      c.width = 3000
      c.height = 2000
      const x = c.getContext('2d')
      x.fillStyle = color
      x.fillRect(0, 0, 3000, 2000)
      x.fillStyle = '#fff'
      x.font = 'bold 400px sans-serif'
      x.fillText(`Foto ${i + 1}`, 600, 1150)
      return c.toDataURL('image/jpeg', 0.9).split(',', 2)[1]
    }, [color, i])
    let buf = Buffer.from(b64, 'base64')
    if (i === 2) {
      buf = withExifDate(buf, '2025:06:07 10:11:12')
    }
    fs.writeFileSync(`/w/photos/foto${i + 1}.jpg`, buf)
  }
}
function withExifDate (jpeg, date) {
  // TIFF (little endian): IFD0 with ExifIFD pointer -> Exif IFD with DateTimeOriginal
  const t = Buffer.alloc(8 + 2 + 12 + 4 + 2 + 12 + 4 + 20)
  t.write('II', 0)
  // [bytes, offset, value]: header, IFD0 (one entry: ExifIFD pointer), Exif IFD (one entry: DateTimeOriginal)
  const fields = [
    [2, 2, 42], [4, 4, 8],
    [2, 8, 1], [2, 10, 0x87_69], [2, 12, 4], [4, 14, 1], [4, 18, 26], [4, 22, 0],
    [2, 26, 1], [2, 28, 0x90_03], [2, 30, 2], [4, 32, 20], [4, 36, 44], [4, 40, 0],
  ]
  for (const [bytes, offset, value] of fields) {
    if (bytes === 2) {
      t.writeUInt16LE(value, offset)
    } else {
      t.writeUInt32LE(value, offset)
    }
  }
  t.write(`${date}\0`, 44, 'latin1')
  const body = Buffer.concat([Buffer.from('Exif\0\0', 'latin1'), t])
  const app1 = Buffer.alloc(4)
  app1.writeUInt16BE(0xFF_E1, 0)
  app1.writeUInt16BE(body.length + 2, 2)
  return Buffer.concat([jpeg.subarray(0, 2), app1, body, jpeg.subarray(2)])
}

const browser = await chromium.launch()
let publicSlug

console.log('1. Recurring events')
const fr = await signIn(browser, accounts.fr)
{
  const page = fr.page
  await page.goto(APP + '/kalender')
  await page.getByRole('button', { name: 'Neuer Termin' }).click()
  const d = dialog(page)
  await d.getByLabel('Titel').fill('E2E Gruppenstunde')
  await d.locator('.v-select:has(label:text("Wiederholen")) .v-field').click()
  await page.locator('.v-overlay--active .v-list-item:has-text("Jede Woche")').click()
  const until = new Date(Date.now() + 36 * 86_400_000)
  await d.getByLabel('Bis einschließlich').fill(until.toLocaleDateString('de-DE'))
  await d.getByLabel('Bis einschließlich').press('Tab')
  await d.getByText(/\d+ Termine,/).waitFor({ timeout: 5000 })
  const summary = await d.getByText(/\d+ Termine,/).innerText()
  check(summary.startsWith('6 Termine'), 'series preview: 6 weekly dates', summary)
  await d.getByRole('button', { name: 'Anlegen' }).click()
  await page.getByText('6 Termine angelegt').waitFor({ timeout: 15_000 })
  await page.waitForURL(/\/termine\//)
  check(true, 'after creating, the first date opens')
  await page.goto(APP + '/kalender')
  await page.locator('[data-test=event-table] tbody tr:has(a):has-text("E2E Gruppenstunde")').first().waitFor({ timeout: 15_000 })
  await page.waitForTimeout(500)
  const rows = page.locator('[data-test=event-table] tbody tr:has(a):has-text("E2E Gruppenstunde")')
  check(await rows.count() === 6, 'all 6 dates in the list', `${await rows.count()}`)
  await rows.nth(2).click()
  await page.waitForURL(/\/termine\//)
  await page.getByText('Teil einer Terminserie').waitFor()
  await page.getByRole('button', { name: 'Bearbeiten' }).click()
  const e = dialog(page)
  await e.getByLabel('Diesen und alle folgenden').check()
  await e.getByLabel('Titel').fill('E2E Gruppenstunde (neu)')
  await e.getByLabel('Uhrzeit Beginn').fill('17:30')
  await e.getByRole('button', { name: 'Speichern' }).click()
  await page.getByText('Termin und alle folgenden gespeichert').waitFor({ timeout: 15_000 })
  const series = await rest(page, `events?select=title,starts_at&title=like.E2E%20Gruppenstunde*&order=starts_at`)
  const renamed = series.filter(s => s.title === 'E2E Gruppenstunde (neu)')
  check(series.length === 6 && renamed.length === 4, '"this and following" changed dates 3-6, kept 1-2', series.map(s => s.title.endsWith('(neu)') ? 'N' : 'A').join(''))
  check(renamed.every(s => new Date(s.starts_at).toLocaleTimeString('de-DE', { timeZone: 'Europe/Berlin' }).startsWith('17:30')), 'new time on all following dates')
  await page.goto(APP + '/kalender')
  await page.locator('[data-test=event-table] tbody tr:has(a):has-text("E2E Gruppenstunde (neu)")').nth(2).click()
  await page.waitForURL(/\/termine\//)
  await page.getByRole('button', { name: 'Löschen' }).click()
  await page.locator('.v-overlay--active .v-list-item:has-text("Diesen und alle folgenden")').click()
  await dialog(page).getByRole('button', { name: 'Löschen' }).click()
  await page.getByText('2 Termine gelöscht').waitFor({ timeout: 15_000 })
  check((await rest(page, 'events?select=id&title=like.E2E%20Gruppenstunde*')).length === 4, 'deleting "this and following" removed dates 5-6')

  // phone: dialogs open full screen
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto(APP + '/kalender')
  await page.getByRole('button', { name: 'Neuer Termin' }).click()
  await page.waitForTimeout(600)
  const box = await page.locator('.v-overlay--active .v-card').last().boundingBox()
  check(box && box.width >= 389 && box.height >= 840, 'dialog is full screen on a phone', box && `${Math.round(box.width)}x${Math.round(box.height)}`)
  await shot(page, 'mobile-event-dialog')
  await page.locator('.v-overlay--active .v-toolbar button:has(.mdi-close)').click()
  await page.setViewportSize({ width: 1400, height: 1000 })
}

console.log('2. Photos of a past event')
{
  const page = fr.page
  await makePhotos(page)
  const [past] = await rest(page, `events?select=id,title&all_day=eq.true&starts_at=lt.${new Date().toISOString()}&order=starts_at.desc&limit=1`)
  await page.goto(`${APP}/termine/${past.id}`)
  await page.getByText('Noch keine Fotos.').waitFor({ timeout: 15_000 })
  await page.locator('input[type=file][accept="image/*"]').setInputFiles(['/w/photos/foto1.jpg', '/w/photos/foto2.jpg', '/w/photos/foto3.jpg'])
  await dialog(page).getByRole('button', { name: 'Hochladen' }).click()
  await page.getByText('3 Fotos hochgeladen').waitFor({ timeout: 60_000 })
  await page.waitForTimeout(1000)
  const tiles = page.locator(':is(.photo-grid, .wall) .tile')
  check(await tiles.count() === 3, 'event shows the 3 photos', `${await tiles.count()}`)
  // only this event's gallery: others may hold real photos
  const [gal] = await rest(page, `galleries?event_id=eq.${past.id}&select=id`)
  const photos = await rest(page, `gallery_photos?gallery_id=eq.${gal.id}&select=width,height,size,taken_at,review&order=taken_at`)
  check(photos.every(p => p.width === 2048 && p.height === 1365), 'photos shrunk to 2048 px', photos.map(p => `${p.width}x${p.height}`).join(' '))
  check(photos[0].taken_at.startsWith('2025-06-07'), 'EXIF capture date read and used for order', photos[0].taken_at)
  check(photos.every(p => p.review === 'pending'), 'new photos wait for review')
  await tiles.first().click()
  await page.locator('.lightbox').waitFor()
  await page.keyboard.press('ArrowRight')
  await page.waitForTimeout(500)
  check((await page.locator('.lightbox .bar').innerText()).startsWith('2 / 3'), 'lightbox navigates with the arrow keys')
  await shot(page, 'lightbox')
  await page.keyboard.press('Escape')
  await page.getByRole('link', { name: 'Zur Galerie' }).click()
  await page.waitForURL(/\/fotos\//)
  await page.getByRole('button', { name: 'Auswählen' }).click()
  await page.locator(':is(.photo-grid, .wall) .tile').nth(0).click()
  await page.locator(':is(.photo-grid, .wall) .tile').nth(1).click()
  await page.getByRole('button', { name: 'Freigeben' }).click()
  await page.getByText('2 Fotos geändert').waitFor()
  // nobody recognizable on them: the people are done, publishing follows by itself
  await page.getByRole('button', { name: 'Personen fertig' }).click()
  await page.getByText('2 Fotos fertig markiert').waitFor()
  await page.getByRole('button', { name: 'Fertig', exact: true }).click()
  await page.locator('.v-switch:has-text("Nicht veröffentlicht") input').click()
  await dialog(page).getByRole('button', { name: 'Veröffentlichen' }).click()
  await page.getByText('Veröffentlicht', { exact: true }).first().waitFor({ timeout: 10_000 })
  check((await page.getByText(/sichtbar sind nur/).innerText()).includes('2 von 3'), 'publishing note: 2 of 3 photos public')
  await shot(page, 'gallery-review');
  [{ public_slug: publicSlug }] = await rest(page, `galleries?event_id=eq.${past.id}&select=public_slug`)
  check(fr.errors.length === 0, 'no request errors', fr.errors.join(' / '))
}

console.log('3. Public gallery without login')
{
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: 'de-DE', timezoneId: 'Europe/Berlin' })
  const page = await ctx.newPage()
  await page.goto(`${APP}/galerie/${encodeURIComponent(publicSlug)}`)
  await page.locator(':is(.photo-grid, .wall) .tile').first().waitFor({ timeout: 20_000 })
  await page.waitForTimeout(1500)
  check(await page.locator(':is(.photo-grid, .wall) .tile').count() === 2, 'only the 2 approved photos without unconsented people are public')
  const loaded = await page.locator('.photo-grid img').evaluateAll(imgs => imgs.every(i => i.complete && i.naturalWidth > 0))
  check(loaded, 'thumbnails load through signed links')
  check(!page.url().includes('auth.'), 'no login needed')
  await shot(page, 'public-gallery-mobile')
  const res = await page.evaluate(async () => (await fetch('/api/public/galleries/nope')).status)
  check(res === 404, 'unknown or unpublished galleries: 404')
  await ctx.close()
}

console.log('4. Avatar and photo consent (parent)')
{
  const { page, errors } = await signIn(browser, accounts.parent)
  await page.locator('.v-card:has-text("Meine Familie") .v-list-item').nth(1).click()
  await page.getByText('Notfallkontakte', { exact: true }).waitFor()
  await page.locator('.v-badge.clickable').click()
  await dialog(page).getByRole('button', { name: 'Foto auswählen' }).waitFor()
  await page.locator('.v-overlay--active input[type=file]').setInputFiles('/w/photos/foto2.jpg')
  await page.locator('.v-overlay--active .stage').waitFor()
  await page.locator('.v-overlay--active .v-slider').click()
  await shot(page, 'avatar-editor')
  await dialog(page).getByRole('button', { name: 'Speichern' }).click()
  await page.getByText('Profilbild gespeichert').waitFor({ timeout: 15_000 })
  await page.waitForTimeout(1000)
  const avatarOk = await page.locator('.v-badge.clickable img').evaluate(i => i.complete && i.naturalWidth > 0).catch(() => false)
  check(avatarOk, 'avatar shown after upload')
  await page.locator('.v-card:has(.v-card-title:text-is("Allgemein")) button').first().click()
  const consent = dialog(page).locator('.v-switch:has-text("Fotoerlaubnis: Website") input')
  const before = await consent.isChecked()
  await consent.click()
  await dialog(page).getByRole('button', { name: 'Speichern' }).click()
  // exact: "Profilbild gespeichert" may still be on screen
  await page.locator('.v-snackbar').getByText('Gespeichert', { exact: true }).first().waitFor({ timeout: 10_000 })
  const [{ photo_consent: after, photo_consent_at: at }] = await rest(page, `persons?select=photo_consent,photo_consent_at&id=eq.${page.url().split('/').pop()}`)
  check(after === !before && (after ? !!at : at === null), 'photo consent saved with its date', `${before} -> ${after}`)
  // leave the placeholder child as it was (spec 10 expects no consent)
  await restWrite(page, 'PATCH', `persons?id=eq.${page.url().split('/').pop()}`, { photo_consent: before })
  await page.goto(APP + '/')
  await page.getByText('Meine Familie').waitFor()
  await page.waitForTimeout(1000)
  check(await page.locator('.v-card:has-text("Meine Familie") img').count() >= 1, 'overview shows the new avatar')
  const small = await page.locator('.v-card:has-text("Meine Familie") img').first().getAttribute('src')
  check(/-sm\.jpg/.test(small ?? ''), 'lists load the small copy of the avatar')
  check(errors.length === 0, 'no request errors', errors.join(' / '))
  await page.context().close()
}

console.log('5. Missing smaller copies are made by the server')
{
  const { page, errors } = await signIn(browser, accounts.stafue)
  const token = await accessToken(page)
  const [{ id: org }] = await rest(page, 'organizations?select=id')
  const call = () => page.evaluate(async ([token, org]) => {
    const res = await fetch('/api/admin/storage/thumbnails', { method: 'POST', headers: { 'authorization': `Bearer ${token}`, 'content-type': 'application/json' }, body: JSON.stringify({ org }) })
    return res.json()
  }, [token, org])
  const first = await call()
  check(first.failed === 0, 'a backfill run has no failures', JSON.stringify(first))
  const second = await call()
  check(second.created === 0 && second.remaining === 0, 'and the next one finds nothing left to do', JSON.stringify(second))
  const [person] = await rest(page, 'persons?photo_path=not.is.null&select=photo_path&limit=1')
  const sm = person.photo_path.replace(/\.jpg$/, '-sm.jpg')
  const exists = await page.evaluate(async ([token, path]) => {
    const cfg = await (await fetch('/config.json')).json()
    const res = await fetch(`/storage/v1/object/sign/avatars/${path}`, { method: 'POST', headers: { 'apikey': cfg.supabase.anonKey, 'authorization': `Bearer ${token}`, 'content-type': 'application/json' }, body: JSON.stringify({ expiresIn: 60 }) })
    return res.status
  }, [token, sm])
  check(exists === 200, 'every avatar has a small copy', `${exists}`)
  check(errors.length === 0, 'no request errors', errors.join(' / '))
  await page.context().close()
}

await fr.page.context().close()
await browser.close()
finish()
