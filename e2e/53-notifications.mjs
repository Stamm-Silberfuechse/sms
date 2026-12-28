// Notification center (#273): a ticket answer reaches the reporter's bell live, the menu shows it and opens its page, /notifications
// lists, filters and deletes, a click on a push (?n=<id>) marks it as read, and on a phone the bell sits left of the search.
import { chromium } from 'playwright'
import { accounts, APP, check, finish, rest, restWrite, shot, signIn } from './lib.mjs'

const browser = await chromium.launch()
const TEXT = 'e2e Glocke: bitte antworten'
const ANSWER = 'e2e Antwort aus der Zentrale'

const { page: admin } = await signIn(browser, accounts.admin)
const { page: fox } = await signIn(browser, accounts.other)

/** a call to sms-api as the signed-in user */
function api (page, method, path) {
  return page.evaluate(async ([method, path]) => {
    const key = Object.keys(localStorage).find(k => k.startsWith('oidc.user:'))
    const token = JSON.parse(localStorage.getItem(key)).access_token
    const res = await fetch(path, { method, headers: { authorization: `Bearer ${token}` } })
    return res.json()
  }, [method, path])
}

// start from an empty center (and without tickets of an earlier, broken run)
await restWrite(admin, 'DELETE', `tickets?message=eq.${encodeURIComponent(TEXT)}`)
await restWrite(fox, 'DELETE', 'notifications?id=not.is.null')
await fox.reload()
await fox.locator('[data-test=app-menu]').waitFor()
check(await fox.locator('[data-test=notification-count]').count() === 0, 'no unread count on an empty center')

console.log('1. A ticket answer arrives at the menu button without reloading')
const [org] = await rest(fox, 'organizations?select=id&limit=1')
const [ticket] = await restWrite(fox, 'POST', 'tickets', { organization_id: org.id, kind: 'wunsch', message: TEXT, page_url: `${APP}/kalender` })
await admin.goto(`${APP}/verwaltung/tickets`)
const tr = admin.locator('[data-test=ticket-table] tr', { hasText: TEXT })
await tr.waitFor()
await tr.getByRole('button', { name: 'Ticket bearbeiten' }).click()
const edit = admin.locator('[data-test=ticket-dialog]')
await edit.locator('[data-test=ticket-answer] textarea').first().fill(ANSWER)
await edit.locator('[data-test=ticket-save-notify]').click()
await edit.waitFor({ state: 'hidden' })
await fox.locator('[data-test=notification-count]').waitFor({ timeout: 15_000 })
check((await fox.locator('[data-test=notification-count]').innerText()).trim() === '1', 'the menu button counts one unread')

console.log('2. The menu shows it and opens its page')
await fox.locator('[data-test=app-menu]').click()
const entries = fox.locator('[data-test=app-menu-list]')
await entries.waitFor()
check(await entries.locator('[data-test=menu-notifications]').count() === 1 && await entries.locator('[data-test=menu-feedback]').count() === 1,
  'the menu has "Benachrichtigungen" and "Feedback" (#106)')
await fox.waitForTimeout(400)
await shot(fox, '53-menu-unread')
const entryText = await entries.locator('[data-test=menu-notifications] .v-badge__badge').textContent()
check(entryText?.trim() === '1', 'the entry shows the unread count', String(entryText))
await entries.locator('[data-test=menu-notifications]').click()
const menu = fox.locator('[data-test=notification-menu]')
await menu.waitFor()
check(await menu.getByText('Dein Feedback').count() === 1 && await menu.getByText(ANSWER).count() === 1, 'the menu shows title and answer')
check(await menu.locator('[data-test=notification-all]').count() === 1, 'the menu has "Alle ansehen"')
await menu.locator('[data-test=notification]').first().click()
await fox.waitForURL(/\/konto/)
await fox.locator('[data-test=app-menu]').waitFor()
await fox.waitForTimeout(500)
check(await fox.locator('[data-test=notification-count]').count() === 0, 'opening it marks it as read')
const [stored] = await rest(fox, 'notifications?select=topic,url,read_at')
check(stored.topic === 'ticket' && stored.url === '/konto' && stored.read_at !== null, 'stored with topic, page and read time', JSON.stringify(stored))

console.log('3. A click on a push marks its notification as read')
await api(fox, 'POST', '/api/push/test')
const [test] = await rest(fox, 'notifications?topic=eq.test&select=id,read_at')
check(test && test.read_at === null, 'the test push lands unread in the center')
await fox.goto(`${APP}/kalender?n=${test.id}`)
await fox.waitForFunction(() => !location.search.includes('n='), null, { timeout: 10_000 })
const [afterPush] = await rest(fox, `notifications?id=eq.${test.id}&select=read_at`)
check(afterPush.read_at !== null, 'read after opening the push link, and the parameter is gone')

console.log('4. The center')
await fox.locator('[data-test=app-menu]').click()
await fox.locator('[data-test=menu-notifications]').click()
await fox.locator('[data-test=notification-all]').click()
await fox.waitForURL(/\/notifications$/)
const list = fox.locator('[data-test=notification-list]')
await list.waitFor()
check(await list.locator('[data-test=notification]').count() === 2, 'all notifications are listed')
await fox.locator('[data-test=notification-filter]').getByRole('button', { name: /Ungelesen/ }).click()
check(await fox.getByText('Alles gelesen.').count() === 1, 'the unread filter is empty')
await fox.locator('[data-test=notification-filter]').getByRole('button', { name: 'Alle' }).click()
await list.locator('[data-test=notification-delete]').first().click()
await fox.waitForTimeout(500)
check((await rest(fox, 'notifications?select=id')).length === 1, 'deleting removes one')

console.log('5. On a phone the search sits left of the menu, the menu rightmost (#112); no floating feedback button any more')
const { page: phone } = await signIn(browser, accounts.other, { width: 390, height: 800 })
const bell = await phone.locator('[data-test=app-menu]').boundingBox()
const search = await phone.locator('[data-test=search-button]').boundingBox()
check(bell && search && search.x < bell.x && bell.x + bell.width > 350, 'menu rightmost, search next to it', JSON.stringify({ bell, search }))
check(await phone.locator('.v-fab', { has: phone.locator('.mdi-message-alert-outline') }).count() === 0, 'no floating feedback button')
await shot(phone, '53-menu-phone')
const { page: wide } = await signIn(browser, accounts.other)
const wideBell = await wide.locator('[data-test=app-menu]').boundingBox()
check(wideBell && wideBell.x > 1300, 'on a wide screen the menu is at the right end', JSON.stringify(wideBell))
await wide.locator('[data-test=app-menu]').click()
await wide.locator('[data-test=app-menu-list]').waitFor()
await shot(wide, '53-menu-open')

await restWrite(admin, 'DELETE', `tickets?id=eq.${ticket.id}`)
await restWrite(fox, 'DELETE', 'notifications?id=not.is.null')
await browser.close()
finish()
