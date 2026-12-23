// Collapsed side bar on a wide screen: the avatar at the bottom sits on the same vertical line as the icons above it (#51).
import { chromium } from 'playwright'
import { accounts, APP, check, finish, shot, signIn } from './lib.mjs'

const browser = await chromium.launch()
const { page } = await signIn(browser, accounts.stafue, { width: 1400, height: 900 })
await page.goto(APP + '/kalender')
await page.locator('.v-navigation-drawer .v-avatar').waitFor({ timeout: 15_000 })
await page.mouse.move(900, 450)
await page.waitForTimeout(600)

const centers = await page.evaluate(() => {
  const drawer = document.querySelector('.v-navigation-drawer').getBoundingClientRect()
  const mid = el => {
    const r = el.getBoundingClientRect()
    return Math.round((r.left + r.right) / 2 - drawer.left)
  }
  return {
    width: Math.round(drawer.width),
    icon: mid(document.querySelector('.v-navigation-drawer [data-tour=account] .v-icon')),
    avatar: mid(document.querySelector('.v-navigation-drawer .v-avatar')),
  }
})
check(centers.width < 80, 'the side bar is collapsed', JSON.stringify(centers))
check(Math.abs(centers.avatar - centers.icon) <= 1, 'avatar and icons share their horizontal centre', JSON.stringify(centers))
check(Math.abs(centers.avatar - centers.width / 2) <= 1, 'the avatar sits in the middle of the collapsed bar', JSON.stringify(centers))
await page.locator('.v-navigation-drawer').screenshot({ path: '/w/shots/rail-avatar.png' })

// expanded on hover: name and e-mail next to it, the avatar does not move
await page.locator('.v-navigation-drawer').hover()
await page.waitForTimeout(600)
const expanded = await page.evaluate(() => {
  const r = document.querySelector('.v-navigation-drawer .v-avatar').getBoundingClientRect()
  const d = document.querySelector('.v-navigation-drawer').getBoundingClientRect()
  return { width: Math.round(d.width), avatar: Math.round((r.left + r.right) / 2 - d.left) }
})
check(expanded.width > 200 && expanded.avatar === centers.avatar, 'expanded: the avatar stays where it was', JSON.stringify(expanded))
await shot(page, 'rail-avatar-expanded')

await browser.close()
finish()
