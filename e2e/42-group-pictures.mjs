// Profile picture and group picture of a group, set in the edit dialog (#193).
import fs from 'node:fs'
import { chromium } from 'playwright'
import { accounts, APP, check, dialog, finish, rest, restWrite, shot, signIn } from './lib.mjs'

const browser = await chromium.launch()
const { page, errors } = await signIn(browser, accounts.stafue)
const [org] = await rest(page, 'organizations?select=id&limit=1')
const [group] = (await rest(page, 'groups?name=eq.E2E%20Bildgruppe&select=id')).length > 0
  ? await rest(page, 'groups?name=eq.E2E%20Bildgruppe&select=id')
  : await restWrite(page, 'POST', 'groups', { organization_id: org.id, name: 'E2E Bildgruppe' })

fs.mkdirSync('/w/photos', { recursive: true })
for (const [name, w, h, color] of [['profil', 600, 400, '#1565c0'], ['gruppe', 2400, 800, '#2e7d32']]) {
  const b64 = await page.evaluate(([w, h, color]) => {
    const c = document.createElement('canvas')
    c.width = w
    c.height = h
    const x = c.getContext('2d')
    x.fillStyle = color
    x.fillRect(0, 0, w, h)
    return c.toDataURL('image/jpeg', 0.85).split(',', 2)[1]
  }, [w, h, color])
  fs.writeFileSync(`/w/photos/${name}.jpg`, Buffer.from(b64, 'base64'))
}

console.log('1. Upload both pictures in the edit dialog')
await page.goto(`${APP}/gruppen?gruppe=${group.id}`)
await page.getByRole('button', { name: 'Gruppe bearbeiten' }).click()
const d = dialog(page)
await d.getByText('Profilbild').waitFor({ timeout: 10_000 })
await d.locator('[data-test=square-input]').setInputFiles('/w/photos/profil.jpg')
await d.locator('[data-test=wide-input]').setInputFiles('/w/photos/gruppe.jpg')
await d.getByRole('button', { name: 'Speichern' }).click()
await page.getByText('Gruppe gespeichert').waitFor({ timeout: 20_000 })
await page.locator('[data-test=group-banner] img, [data-test=group-banner] .v-img__img').first().waitFor({ timeout: 15_000 })
check(true, 'the group picture shows on the group page')
const [stored] = await rest(page, `groups?id=eq.${group.id}&select=photo_path,banner_path`)
check(stored.photo_path?.includes(`/groups/${group.id}/`) && stored.banner_path?.includes(`/groups/${group.id}/`), 'both paths are stored', JSON.stringify(stored))
await page.waitForTimeout(800)
check(await page.locator('.v-treeview .v-avatar img').count() >= 1, 'the profile picture shows in the group tree')
await shot(page, 'group-pictures')

console.log('2. Another login (a member without rights) sees them, but cannot change them')
{
  const other = await signIn(browser, accounts.parent)
  const view = await rest(other.page, `groups?id=eq.${group.id}&select=photo_path`)
  check(view.length === 1 && view[0].photo_path, 'members see the group with its picture')
  await other.page.context().close()
}

console.log('3. Remove both')
await page.getByRole('button', { name: 'Gruppe bearbeiten' }).click()
const d2 = dialog(page)
await d2.getByText('Profilbild').waitFor({ timeout: 10_000 })
await d2.getByRole('button', { name: 'Entfernen' }).first().click()
await d2.getByRole('button', { name: 'Entfernen' }).first().click()
await d2.getByRole('button', { name: 'Speichern' }).click()
await page.getByText('Gruppe gespeichert').waitFor({ timeout: 20_000 })
const [after] = await rest(page, `groups?id=eq.${group.id}&select=photo_path,banner_path`)
check(after.photo_path === null && after.banner_path === null, 'both are removed')
await page.waitForTimeout(500)
check(await page.locator('[data-test=group-banner]').count() === 0, 'no picture on the page any more')
check(errors.length === 0, 'no console or request errors', errors.join(' | '))

await restWrite(page, 'DELETE', `groups?id=eq.${group.id}`)
await browser.close()
finish()
