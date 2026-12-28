// Listen wie das Protokoll (#105): on every list page the search, filter chips, switches and view toggles stand in a card together with
// the list (tabs above the card are page navigation and stay outside). Fundsachen and Chronik also fit a phone.
import { chromium } from 'playwright'
import { accounts, APP, check, finish, shot, signIn } from './lib.mjs'

const ROUTES = ['mitglieder', 'mitglieder/haushalte', 'mitglieder/listen', 'kalender', 'fundsachen', 'fotos', 'mails', 'mails/versendet', 'mails/archiv',
  'verwaltung/zugaenge', 'verwaltung/links', 'verwaltung/ankuendigungen', 'verwaltung/tickets', 'verwaltung/protokoll', 'finanzen', 'auslagen', 'kassenbuch']

function outsideOfCards (page) {
  return page.evaluate(() => [...document.querySelectorAll('.v-main .v-text-field, .v-main .v-select, .v-main .v-chip-group, .v-main .v-btn-toggle, .v-main .v-switch')]
    .filter(el => el.offsetParent && !el.closest('.v-card, .v-overlay, .v-dialog'))
    .map(el => `${el.className.match(/v-(text-field|select|chip-group|btn-toggle|switch)\b/)?.[0]}: ${(el.textContent ?? '').trim().slice(0, 30)}`))
}

const browser = await chromium.launch()
{
  const { page } = await signIn(browser, accounts.admin, { width: 1400, height: 900 })
  for (const route of ROUTES) {
    await page.goto(`${APP}/${route}`)
    await page.locator('.v-main .v-card').first().waitFor({ timeout: 15_000 })
    await page.waitForTimeout(1200)
    const outside = await outsideOfCards(page)
    check(outside.length === 0, `/${route}: Suche und Filter stehen in einer Karte`, outside.join(' | '))
  }
  for (const route of ['fundsachen', 'fotos']) {
    await page.goto(`${APP}/${route}`)
    const card = page.locator('[data-test=list-card]')
    await card.waitFor()
    check(await card.locator('.v-text-field').count() === 1, `/${route}: die Karte beginnt mit der Suche`)
    if (route === 'fundsachen') {
      // the tiles keep the card's inner margin (MasonryGrid ignores padding on itself)
      await card.locator('.v-card').first().waitFor()
      await page.waitForTimeout(800)
      const inset = await card.evaluate(c => {
        const outer = c.getBoundingClientRect()
        const items = [...c.querySelectorAll('.v-card')].map(e => e.getBoundingClientRect()).filter(r => r.width > 0)
        return items.length === 0 ? null : Math.min(...items.map(r => Math.min(r.left - outer.left, outer.right - r.right)))
      })
      check(inset !== null && inset >= 12, `/${route}: die Kacheln halten Abstand zum Kartenrand`, `${inset}px`)
    }
    await page.waitForTimeout(1200)
    await shot(page, `91-${route}`)
  }
  await page.context().close()
}
{
  const { page } = await signIn(browser, accounts.admin, { width: 360, height: 740 })
  for (const route of ['fundsachen', 'fotos']) {
    await page.goto(`${APP}/${route}`)
    await page.locator('[data-test=list-card]').waitFor()
    await page.waitForTimeout(1200)
    check(!(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)), `/${route} am Handy: nichts ragt über den Rand`)
    await shot(page, `91-${route}-handy`)
  }
  await page.context().close()
}
await browser.close()
finish()
