// The start page shows its cards together: after they appear, none of them moves (#210).
import { chromium } from 'playwright'
import { accounts, APP, check, finish, signIn } from './lib.mjs'

const browser = await chromium.launch()
const { page, errors } = await signIn(browser, accounts.parent, { width: 1280, height: 900 })
for (let i = 1; i <= 3; i++) {
  await page.goto(APP + '/')
  await page.locator('[data-test=home-loading]').waitFor({ state: 'detached', timeout: 15_000 })
  const positions = () => page.locator('.v-card').evaluateAll(els => els.map(e => {
    const r = e.getBoundingClientRect()
    return `${Math.round(r.x)},${Math.round(r.y + window.scrollY)}`
  }).join('|'))
  await page.locator('.v-card').first().waitFor()
  await page.waitForTimeout(800)
  const first = await positions()
  await page.waitForTimeout(1500)
  const second = await positions()
  check(first === second, `visit ${i}: the cards stay where they appeared`)
}
check(errors.length === 0, 'no request errors', errors.join('; '))
await browser.close()
finish()
