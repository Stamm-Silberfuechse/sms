// The avatar of a login (#60): a login that is one member (1:1) shows that member's picture in the side bar and in Mein Konto, and
// changes it there; a login without a person of its own (household logins, administrators) keeps its initials and has nothing to change.
import { chromium } from 'playwright'
import { accounts, APP, check, dialog, finish, rest, restWrite, shot, signIn } from './lib.mjs'

const browser = await chromium.launch()

console.log('1. A login that is one member')
const { page, errors } = await signIn(browser, accounts.other, { width: 1400, height: 900 })
const me = await rest(page, 'rpc/me')
const self = (me.persons ?? []).find(p => p.self)
check(Boolean(self), 'the test login is linked to one person', JSON.stringify((me.persons ?? []).map(p => p.self)))
const before = self?.photo_path ?? null
try {
  await page.goto(`${APP}/konto`)
  await page.locator('[data-test=account-avatar-edit]').click()
  await dialog(page).getByRole('button', { name: 'Foto auswählen' }).waitFor()
  await page.locator('.v-overlay--active input[type=file]').setInputFiles('/w/photos/foto2.jpg')
  await page.locator('.v-overlay--active .stage').waitFor()
  await dialog(page).getByRole('button', { name: 'Speichern' }).click()
  await page.getByText('Profilbild gespeichert').waitFor({ timeout: 15_000 })
  const loaded = sel => page.locator(sel).first().evaluate(i => i.complete && i.naturalWidth > 0)
  await page.locator('.v-navigation-drawer [data-test=account-avatar] img').waitFor({ timeout: 10_000 })
  await page.waitForTimeout(800)
  check(await loaded('.v-navigation-drawer [data-test=account-avatar] img'), 'the side bar shows the new picture right away')
  check(await loaded('[data-test=account-avatar-edit] img'), 'and so does Mein Konto')
  const [person] = await rest(page, `persons?id=eq.${self.id}&select=photo_path`)
  check(Boolean(person?.photo_path) && person.photo_path !== before, 'it is the picture of the member itself (persons.photo_path)')
  await page.locator('.v-navigation-drawer').screenshot({ path: '/w/shots/account-avatar.png' })
} finally {
  if (self) {
    await restWrite(page, 'PATCH', `persons?id=eq.${self.id}`, { photo_path: before })
  }
}
check(errors.length === 0, 'no request errors', errors.join(' / '))
await page.context().close()

console.log('2. A login without a person of its own')
const admin = await signIn(browser, accounts.admin, { width: 1400, height: 900 })
const adminMe = await rest(admin.page, 'rpc/me')
check(!(adminMe.persons ?? []).some(p => p.self), 'the administration login has no person of its own')
check(await admin.page.locator('.v-navigation-drawer [data-test=account-avatar] img').count() === 0
  && /^[A-ZÄÖÜ]{1,2}$/.test((await admin.page.locator('.v-navigation-drawer [data-test=account-avatar]').innerText()).trim()), 'it keeps its initials')
await admin.page.goto(`${APP}/konto`)
await admin.page.getByText('Dein Login').or(admin.page.locator('.v-card-item').first()).first().waitFor()
check(await admin.page.locator('[data-test=account-avatar-edit]').count() === 0, 'and has no picture to change')
await shot(admin.page, 'account-no-avatar')

await browser.close()
finish()
