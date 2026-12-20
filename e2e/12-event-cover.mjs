// Event covers: upload in the cover dialog, choose from the gallery, thumbnails in the lists, and the
// public registration page showing the cover only once the photo is approved and finished.
import fs from 'node:fs'
import { chromium } from 'playwright'
import { accounts, APP, check, dialog, finish, rest, restWrite, shot, signIn } from './lib.mjs'

const browser = await chromium.launch()
const { page, errors } = await signIn(browser, accounts.stafue)
const [org] = await rest(page, 'organizations?select=id&slug=eq.silberfuechse')
const [calendar] = await rest(page, `calendars?organization_id=eq.${org.id}&registration_enabled=eq.true&select=id&limit=1`)

fs.mkdirSync('/w/photos', { recursive: true })
for (const [i, color] of ['#6a1b9a', '#00838f'].entries()) {
  const b64 = await page.evaluate(([color, i]) => {
    const c = document.createElement('canvas')
    c.width = 1800
    c.height = 1200
    const x = c.getContext('2d')
    x.fillStyle = color
    x.fillRect(0, 0, 1800, 1200)
    x.fillStyle = '#fff59d'
    x.fillRect(100 + i * 300, 700, 500, 300)
    return c.toDataURL('image/jpeg', 0.85).split(',', 2)[1]
  }, [color, i])
  fs.writeFileSync(`/w/photos/cover${i + 1}.jpg`, Buffer.from(b64, 'base64'))
}
const [event] = await restWrite(page, 'POST', 'events', {
  organization_id: org.id, calendar_id: calendar.id, title: 'E2E Titelbild', registration: true,
  starts_at: new Date(Date.now() + 10 * 864e5).toISOString(),
})
const [{ registration_slug: slug }] = await rest(page, `events?id=eq.${event.id}&select=registration_slug`)
const publicCover = () => page.evaluate(async s => (await (await fetch(`/api/public/registrations/${s}`, { cache: 'no-store' })).json()).cover, slug)

console.log('1. Upload a cover')
await page.goto(`${APP}/termine/${event.id}`)
await page.getByRole('button', { name: 'Titelbild hinzufügen' }).waitFor({ timeout: 15_000 })
await shot(page, 'cover-add')
await page.getByRole('button', { name: 'Titelbild hinzufügen' }).click()
let d = dialog(page)
await page.waitForTimeout(600)
await shot(page, 'cover-dialog-empty')
check(await d.getByText('Noch kein Titelbild').count() > 0, 'no cover yet')
await d.locator('input[type=file]').setInputFiles('/w/photos/cover1.jpg')
await d.locator('.cover-banner__image').waitFor({ timeout: 30_000 })
check(true, 'the uploaded photo becomes the cover')
await d.getByRole('button', { name: 'Schließen' }).click()
await page.locator('.v-overlay--active').waitFor({ state: 'detached', timeout: 10_000 })
await page.locator('.cover-banner__image:visible').first().waitFor({ timeout: 15_000 })
check(await page.locator('.v-main .cover-banner__image:visible').count() === 1, 'the event page shows the banner')
await page.waitForTimeout(500)
await shot(page, 'cover-event')

console.log('2. In the lists')
// the desktop table has no thumbnails; the list on a phone shows the cover
await page.setViewportSize({ width: 390, height: 844 })
await page.goto(`${APP}/kalender`)
const row = page.locator('.v-list-item', { hasText: 'E2E Titelbild' })
await row.waitFor({ timeout: 15_000 })
// images load when they come into view (the list is long)
await row.scrollIntoViewIfNeeded()
await row.locator('.event-thumb img').waitFor({ timeout: 15_000 }).catch(() => {})
check(await row.locator('.event-thumb img').count() === 1, 'the calendar list shows the cover thumbnail')
await shot(page, 'cover-list')
await page.setViewportSize({ width: 1400, height: 1000 })

console.log('3. Public page: only once approved and finished')
check(await publicCover() === null, 'unfinished photo: no cover on the public page')
const [photo] = await rest(page, `gallery_photos?select=id,review,faces_status&gallery_id=in.(${(await rest(page, `galleries?event_id=eq.${event.id}&select=id`)).map(g => g.id).join(',')})`)
check(photo.review === 'approved', 'a reviewer\'s own upload is approved at once')
await restWrite(page, 'POST', 'rpc/set_faces_checked', { photos: [photo.id], checked: true })
const cover = await publicCover()
check(cover !== null && cover.url.includes('/storage/v1/'), 'approved and nobody on it: the public page shows the cover')

console.log('4. Choose another photo from the gallery')
await page.goto(`${APP}/termine/${event.id}`)
await page.getByRole('button', { name: 'Ändern' }).click()
d = dialog(page)
const before = (await rest(page, `events?id=eq.${event.id}&select=cover_photo_id`))[0].cover_photo_id
await d.locator('input[type=file]').setInputFiles('/w/photos/cover2.jpg')
await page.waitForFunction(() => document.querySelectorAll('.v-overlay--active .cover-banner__image').length > 0)
await page.waitForTimeout(3000)
check((await rest(page, `events?id=eq.${event.id}&select=cover_photo_id`))[0].cover_photo_id !== before, 'a second upload replaces the cover')
check(await publicCover() === null, 'the new cover is unfinished again, so not public')
await d.getByRole('button', { name: 'Aus der Galerie wählen' }).click()
await d.locator('.choice').nth(1).waitFor({ timeout: 30_000 })
await d.locator('.choice:not(.choice--current)').first().click()
await page.waitForTimeout(800)
const after = (await rest(page, `events?id=eq.${event.id}&select=cover_photo_id`))[0].cover_photo_id
check(after === before, 'choosing the first photo of the gallery brings it back')
check(await publicCover() !== null, 'which was finished, so it is public again')
await d.getByRole('button', { name: 'Entfernen' }).click()
await page.waitForTimeout(500)
check((await rest(page, `events?id=eq.${event.id}&select=cover_path`))[0].cover_path === null, 'removing the cover keeps the photo in the gallery')
check(errors.length === 0, 'no request errors', errors.join('; '))

await browser.close()
finish()
