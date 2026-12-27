// Leere Spalten (#82): a card that has nothing to show renders nothing (v-if), but its v-col stayed and added a row plus the grid
// gap (even at height 0), so Mein Konto had a big hole under "Deine Rollen". Now no visible grid column may be empty, on Mein Konto and a few
// other pages built the same way; on Mein Konto the card after "Deine Rollen" follows at the normal gap.
import { chromium } from 'playwright'
import { accounts, APP, check, finish, shot, signIn } from './lib.mjs'

const browser = await chromium.launch()
const { page } = await signIn(browser, accounts.stafue)

for (const path of ['/konto', '/', '/einstellungen', '/mitglieder']) {
  await page.goto(`${APP}${path}`)
  await page.waitForLoadState('networkidle')
  const empty = await page.locator('.v-col').evaluateAll(cols =>
    cols.filter(c => c.children.length === 0 && !c.textContent.trim() && getComputedStyle(c).display !== 'none').length)
  check(empty === 0, `${path}: keine leere Spalte nimmt Platz ein`, `(${empty})`)
}

await page.goto(`${APP}/konto`)
await page.waitForLoadState('networkidle')
const roles = page.locator('.v-col', { hasText: 'Deine Rollen' }).last()
const gap = await roles.evaluate(col => {
  let next = col.nextElementSibling
  while (next && next.children.length === 0) {
    next = next.nextElementSibling
  }
  const style = getComputedStyle(col.parentElement)
  return { gap: next.getBoundingClientRect().top - col.getBoundingClientRect().bottom, rowGap: Number.parseFloat(style.rowGap) || 0 }
})
check(gap.gap <= gap.rowGap + 1, 'Mein Konto: nach „Deine Rollen“ folgt die nächste Karte im normalen Abstand', `(${Math.round(gap.gap)} px)`)
await shot(page, '86-konto')

await browser.close()
finish()
