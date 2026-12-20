// Chronik & Fotos: which events are listed (override per event), motto, filters and sorting, photo details
// (capture time from EXIF, photographer), bulk time shift, the entry page (header, wall, previous/next).
import fs from 'node:fs'
import { chromium } from 'playwright'
import { accounts, APP, check, dialog, finish, rest, restWrite, shot, signIn } from './lib.mjs'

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
const { page, errors } = await signIn(browser, accounts.stafue)
const [org] = await rest(page, 'organizations?select=id&slug=eq.silberfuechse')
const YEAR = 2019

fs.mkdirSync('/w/photos', { recursive: true })
for (const [i, color] of ['#4e342e', '#1b5e20', '#0d47a1'].entries()) {
  const b64 = await page.evaluate(([color, i]) => {
    const c = document.createElement('canvas')
    c.width = 1500
    c.height = i === 1 ? 1500 : 1000
    const x = c.getContext('2d')
    x.fillStyle = color
    x.fillRect(0, 0, c.width, c.height)
    x.fillStyle = '#ffe082'
    x.fillRect(200 + i * 200, 300, 300, 300)
    return c.toDataURL('image/jpeg', 0.85).split(',', 2)[1]
  }, [color, i])
  fs.writeFileSync(`/w/photos/chronik${i + 1}.jpg`, withExifDate(Buffer.from(b64, 'base64'), `${YEAR}:07:20 10:${i}0:00`))
}
const [lager] = await restWrite(page, 'POST', 'events', { organization_id: org.id, title: 'E2E Chronik Lager', starts_at: `${YEAR}-07-20T08:00:00Z`, ends_at: `${YEAR}-07-22T12:00:00Z` })
const [singen] = await restWrite(page, 'POST', 'events', { organization_id: org.id, title: 'E2E Chronik Singen', starts_at: `${YEAR}-07-02T16:00:00Z` })
const [abend] = await restWrite(page, 'POST', 'events', { organization_id: org.id, title: 'E2E Chronik Gruppenabend', starts_at: `${YEAR}-03-05T16:00:00Z`, in_chronik: false })
const entries = () => page.locator('[data-test=chronik-entry]')
const titles = async () => (await entries().allInnerTexts()).map(t => t.split('\n', 1)[0])

console.log('1. Which events are listed')
await page.goto(`${APP}/fotos?jahr=${YEAR}`)
await entries().first().waitFor({ timeout: 15_000 })
check((await titles()).join('|') === 'E2E Chronik Singen|E2E Chronik Lager', 'listed oldest first; the event with its switch off is missing', (await titles()).join('|'))
await page.goto(`${APP}/termine/${abend.id}`)
await page.getByRole('button', { name: 'Bearbeiten' }).click()
let d = dialog(page)
check((await d.locator('.v-select:has(label:text("In der Chronik"))').innerText()).includes('Nein'), 'the event dialog shows the override "Nein"')
await d.locator('.v-select:has(label:text("In der Chronik")) .v-field').click()
await page.getByRole('option', { name: 'Ja', exact: true }).click()
await d.getByRole('button', { name: 'Speichern' }).click()
await page.waitForTimeout(1500)
await page.goto(`${APP}/fotos?jahr=${YEAR}`)
await entries().first().waitFor({ timeout: 15_000 })
check((await titles()).length === 3 && (await titles())[0] === 'E2E Chronik Gruppenabend', 'switching the event to "Ja" lists it')

console.log('2. Motto, filters, sorting')
await page.getByRole('button', { name: 'Motto eintragen' }).click()
d = dialog(page)
await d.getByLabel('Motto des Jahres').fill('E2E Vollgas')
await d.getByRole('button', { name: 'Speichern' }).click()
await page.getByText('„E2E Vollgas“').waitFor({ timeout: 10_000 })
check(true, 'the motto shows under the year')
await page.getByRole('textbox', { name: 'Suchen' }).fill('singen')
check((await titles()).join('|') === 'E2E Chronik Singen', 'search narrows the list')
await page.getByRole('textbox', { name: 'Suchen' }).fill('')
await page.getByRole('button', { name: 'Älteste zuerst' }).click()
check((await titles())[0] === 'E2E Chronik Lager', 'newest first flips the order')
await page.getByRole('button', { name: 'Kacheln' }).click()
check(await page.locator('.v-card[data-test=chronik-entry]').count() === 3, 'tile view shows the same entries')
await page.getByRole('button', { name: 'Liste' }).click()
await page.getByRole('button', { name: 'Vorheriges Jahr' }).waitFor()
check(true, 'year arrows are there')

console.log('3. Upload with photographer')
await page.goto(`${APP}/termine/${lager.id}`)
await page.getByText('Noch keine Fotos.').waitFor({ timeout: 15_000 })
await page.locator('input[type=file][accept="image/*"]').setInputFiles(['/w/photos/chronik1.jpg', '/w/photos/chronik2.jpg', '/w/photos/chronik3.jpg'])
d = dialog(page)
await d.getByText('3 Fotos, aufgenommen 20.07.2019').waitFor({ timeout: 10_000 })
check(true, 'the dialog summarizes the capture times from EXIF')
await d.getByText('Jemand außerhalb').click()
await d.getByLabel('Name der Fotografin / des Fotografen').fill('E2E Fotograf')
await d.getByRole('button', { name: 'Hochladen' }).click()
await page.getByText('3 Fotos hochgeladen').waitFor({ timeout: 60_000 })
const [gallery] = await rest(page, `galleries?event_id=eq.${lager.id}&select=id`)
const photos = await rest(page, `gallery_photos?gallery_id=eq.${gallery.id}&select=id,taken_at,taken_at_source,photographer_name,original_name&order=taken_at`)
check(photos.length === 3 && photos.every(p => p.taken_at_source === 'exif' && p.photographer_name === 'E2E Fotograf' && p.original_name.startsWith('chronik')), 'stored with source, photographer and file name')

console.log('4. The entry page')
await page.goto(`${APP}/fotos/${gallery.id}`)
await page.locator('.wall .tile').first().waitFor({ timeout: 20_000 })
await page.getByText('Fotos: E2E Fotograf').waitFor({ timeout: 10_000 }).catch(() => {})
check(await page.getByText('Fotos: E2E Fotograf').count() > 0, 'header names the photographer')
await page.getByRole('link', { name: /E2E Chronik Singen/ }).waitFor({ timeout: 10_000 }).catch(() => {})
check(await page.getByRole('link', { name: /E2E Chronik Singen/ }).count() > 0, 'previous entry is offered')
const widths = await page.evaluate(() => [document.documentElement.scrollWidth, document.documentElement.clientWidth])
check(widths[0] <= widths[1], 'no horizontal scrolling at 1400 px', widths.join('/'))
await shot(page, 'chronik-entry')
await page.locator('.wall .tile').first().click()
await page.getByRole('button', { name: 'Details' }).click()
d = dialog(page)
await d.getByText('laut Kamera').waitFor({ timeout: 10_000 })
check(await d.getByText('E2E Fotograf').count() > 0, 'details: capture time "laut Kamera" and the photographer')
await d.getByRole('button', { name: 'Schließen' }).click()

console.log('5. Shift the time')
await page.keyboard.press('Escape')
await page.getByRole('button', { name: 'Auswählen' }).click()
await page.getByRole('button', { name: 'Alle', exact: true }).click()
await page.getByRole('button', { name: 'Zeit verschieben' }).click()
d = dialog(page)
await d.getByLabel('Stunden').fill('1')
await d.getByRole('button', { name: 'Verschieben' }).click()
await page.getByText('Aufnahmezeit verschoben').first().waitFor({ timeout: 10_000 })
const after = await rest(page, `gallery_photos?gallery_id=eq.${gallery.id}&select=taken_at,taken_at_source&order=taken_at`)
check(after.every(p => p.taken_at_source === 'manual') && Date.parse(after[0].taken_at) - Date.parse(photos[0].taken_at) === 3_600_000, 'all photos moved by an hour and marked manual')

console.log('6. Phone')
{
  const { page: phone } = await signIn(browser, accounts.stafue, { width: 390, height: 800 })
  await phone.goto(`${APP}/fotos/${gallery.id}`)
  await phone.locator('.wall .tile').first().waitFor({ timeout: 20_000 })
  const w = await phone.evaluate(() => [document.documentElement.scrollWidth, document.documentElement.clientWidth])
  check(w[0] <= w[1], 'no horizontal scrolling on the entry page', w.join('/'))
  await phone.goto(`${APP}/fotos?jahr=${YEAR}`)
  await phone.locator('[data-test=chronik-entry]').first().waitFor({ timeout: 15_000 })
  const w2 = await phone.evaluate(() => [document.documentElement.scrollWidth, document.documentElement.clientWidth])
  check(w2[0] <= w2[1], 'nor on the overview', w2.join('/'))
  await shot(phone, 'chronik-phone')
  await phone.context().close()
}
check(errors.length === 0, 'no request errors', errors.join('; '))
void singen

await browser.close()
finish()
