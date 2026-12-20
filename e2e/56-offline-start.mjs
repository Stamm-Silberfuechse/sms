// Offline start (#283): with the service worker in place, the app starts without a connection and shows the offline page
// (also when the access token ran out meanwhile: the session is kept, not thrown away), goes back to where it was once the
// server answers, and shows a banner when the connection drops while the app is open.
import { chromium } from 'playwright'
import { accounts, APP, check, finish, shot, signIn } from './lib.mjs'

const browser = await chromium.launch()
const { page } = await signIn(browser, accounts.admin)
const context = page.context()

console.log('1. The service worker keeps the page and config.json')
await page.evaluate(() => navigator.serviceWorker.ready)
await page.reload()
await page.waitForFunction(() => !!navigator.serviceWorker.controller)
await page.goto(`${APP}/kalender`)
await page.locator('main').waitFor()
await page.waitForLoadState('networkidle')
const cached = await page.evaluate(async () => (await caches.keys()).toSorted())
check(cached.includes('sms-page') && cached.includes('sms-config'), 'page and config are cached', cached.join(', '))
const personal = await page.evaluate(async () => {
  const urls = []
  for (const name of await caches.keys()) {
    const cache = await caches.open(name)
    urls.push(...(await cache.keys()).map(r => new URL(r.url).pathname))
  }
  return urls.filter(u => /^\/(?:api|rest|storage|realtime)\//.test(u))
})
check(personal.length === 0, 'no answers of the API, database or storage in the cache', personal.join(', '))

console.log('2. Offline, the app starts on the offline page, with an expired token')
// the access token runs out while the phone has no connection: the refresh fails, the session must stay
await page.evaluate(() => {
  const key = Object.keys(localStorage).find(k => k.startsWith('oidc.user:'))
  const user = JSON.parse(localStorage.getItem(key))
  user.expires_at = Math.floor(Date.now() / 1000) - 60
  localStorage.setItem(key, JSON.stringify(user))
})
await context.setOffline(true)
await page.goto(`${APP}/kalender`)
await page.locator('[data-test=offline-page]').waitFor({ timeout: 20_000 })
await shot(page, '56-offline')
check(new URL(page.url()).pathname === '/offline', 'on the offline page', page.url())
check(new URL(page.url()).searchParams.get('from') === '/kalender', 'it knows where to go back')
check(await page.evaluate(() => Object.keys(localStorage).some(k => k.startsWith('oidc.user:'))), 'the session is kept')

console.log('3. Back online, the app goes back to the page')
await context.setOffline(false)
await page.waitForURL(url => url.pathname === '/kalender', { timeout: 40_000 })
await page.locator('[data-test=offline-banner]').waitFor({ state: 'detached', timeout: 20_000 }).catch(() => {})
check(await page.locator('[data-test=offline-banner]').count() === 0, 'no offline banner with a connection')

console.log('4. The connection drops while the app is open')
await context.setOffline(true)
await page.locator('[data-test=offline-banner]').waitFor({ timeout: 10_000 })
check(true, 'the banner says the app is offline')
await page.locator('[data-test=offline-banner]').getByRole('link', { name: 'Offline-Ansicht' }).click()
await page.locator('[data-test=offline-page]').waitFor()
check(await page.locator('[data-test=offline-retry]').count() === 1, 'the offline page has "Erneut versuchen"')
await context.setOffline(false)
await page.waitForURL(url => url.pathname === '/kalender', { timeout: 40_000 })
check(true, 'and returns once the server answers')

await browser.close()
finish()
