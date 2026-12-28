// Galerie: Datum und Ort auf zwei Zeilen (#101): on the page of a gallery with a place, the place stands below the date, on a desktop and on a
// phone, and nothing sticks out.
import { chromium } from 'playwright'
import { accounts, APP, check, finish, rest, shot, signIn } from './lib.mjs'

const browser = await chromium.launch()
for (const [viewport, device] of [[{ width: 1280, height: 900 }, 'Desktop'], [{ width: 360, height: 740 }, 'Handy']]) {
  const { page } = await signIn(browser, accounts.admin, viewport)
  const galleries = await rest(page, 'galleries?select=id,events(location)&event_id=not.is.null&limit=200')
  const g = galleries.find(x => x.events?.location)
  await page.goto(`${APP}/fotos/${g.id}`)
  const row = page.locator('[data-test=when-where]')
  await row.waitFor({ timeout: 15_000 })
  const [date, place] = await Promise.all([row.locator('> *').nth(0).boundingBox(), row.locator('> *').nth(1).boundingBox()])
  check(place.y >= date.y + date.height - 1, `${device}: der Ort steht unter dem Datum`, JSON.stringify({ date, place }))
  check(Math.abs(place.x - date.x) < 2, `${device}: beide beginnen links bündig`)
  check(!(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)), `${device}: nichts ragt über den Rand`)
  await shot(page, `90-datum-ort-${device.toLowerCase()}`)
  await page.context().close()
}
await browser.close()
finish()
