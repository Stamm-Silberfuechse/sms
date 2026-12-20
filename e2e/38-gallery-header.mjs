// The gallery page of an event on a phone: the cover fills its banner (#180), the place is not underlined (#181).
import fs from 'node:fs'
import { chromium } from 'playwright'
import { accounts, APP, check, dialog, finish, rest, restWrite, shot, signIn } from './lib.mjs'

const PHONE = { width: 412, height: 900 }
const browser = await chromium.launch()
const { page, errors } = await signIn(browser, accounts.stafue, PHONE)
const [org] = await rest(page, 'organizations?select=id&slug=eq.silberfuechse')
const [calendar] = await rest(page, `calendars?organization_id=eq.${org.id}&select=id&limit=1`)

// a wide panorama, like the photo of the report
fs.mkdirSync('/w/photos', { recursive: true })
const b64 = await page.evaluate(() => {
  const c = document.createElement('canvas')
  c.width = 2400
  c.height = 600
  const x = c.getContext('2d')
  x.fillStyle = '#2e7d32'
  x.fillRect(0, 0, 2400, 600)
  return c.toDataURL('image/jpeg', 0.85).split(',', 2)[1]
})
fs.writeFileSync('/w/photos/panorama.jpg', Buffer.from(b64, 'base64'))
const [event] = await restWrite(page, 'POST', 'events', {
  organization_id: org.id, calendar_id: calendar.id, title: 'E2E Galeriekopf', location: 'Stammesheim',
  starts_at: new Date(Date.now() - 10 * 864e5).toISOString(),
})

console.log('1. Give the event a panorama cover')
await page.goto(`${APP}/termine/${event.id}`)
await page.getByRole('button', { name: 'Titelbild hinzufügen' }).click()
const d = dialog(page)
await d.locator('input[type=file]').setInputFiles('/w/photos/panorama.jpg')
await d.locator('.cover-banner__image').waitFor({ timeout: 30_000 })
await d.getByRole('button', { name: 'Schließen' }).click()
await page.locator('.v-overlay--active').waitFor({ state: 'detached', timeout: 10_000 })

console.log('2. The gallery page on a phone')
const [gallery] = await rest(page, `galleries?event_id=eq.${event.id}&select=id`)
await page.goto(`${APP}/fotos/${gallery.id}`)
const banner = page.locator('.v-main .cover-banner')
await banner.locator('.cover-banner__image img').waitFor({ timeout: 15_000 })
await page.waitForTimeout(800)
for (const y of [0, 150]) {
  await page.evaluate(top => window.scrollTo(0, top), y)
  await page.waitForTimeout(300)
  const gap = await banner.evaluate(b => {
    const outer = b.getBoundingClientRect()
    const img = b.querySelector('.cover-banner__image').getBoundingClientRect()
    return { top: Math.round(img.top - outer.top), bottom: Math.round(outer.bottom - img.bottom) }
  })
  check(gap.top <= 0 && gap.bottom <= 0, `scrolled ${y}px: the cover covers the whole banner`, JSON.stringify(gap))
}
await page.evaluate(() => window.scrollTo(0, 0))
const place = page.locator('.v-main a', { hasText: 'Stammesheim' })
check(await place.evaluate(a => getComputedStyle(a).textDecorationLine) === 'none', 'the place is not underlined')
await shot(page, 'gallery-header-phone')

check(errors.length === 0, 'no request errors', errors.join('; '))
await browser.close()
finish()
