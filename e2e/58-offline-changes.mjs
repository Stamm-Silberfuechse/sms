// Changes offline (#285): in the Fahrtenmappe, attendance and an incident are noted without a connection, wait (encrypted) and
// are sent once the connection is back; locked, the banner asks for the passkey first. The incident text reaches the
// database only sealed, shows on the event page for the leaders, and logging out with unsent changes asks first.
import { chromium } from 'playwright'
import { accessToken, accounts, apiCall, APP, check, finish, rest, restWrite, shot, signIn } from './lib.mjs'

const browser = await chromium.launch()
const NOTE = 'E2E Zecke am Knie entfernt, Stelle markiert'

const { page: admin } = await signIn(browser, accounts.admin)
const { page: leader } = await signIn(browser, accounts.parent)
const cdp = await leader.context().newCDPSession(leader)
await cdp.send('WebAuthn.enable')
await cdp.send('WebAuthn.addVirtualAuthenticator', {
  options: { protocol: 'ctap2', transport: 'internal', hasResidentKey: true, hasUserVerification: true, isUserVerified: true, hasPrf: true, automaticPresenceSimulation: true },
})

console.log('0. A group led by the parent login, a child in it, an event starting today')
const sub = JSON.parse(Buffer.from((await accessToken(leader)).split('.', 2)[1], 'base64url').toString()).sub
const [me] = await rest(admin, `persons?select=id,organization_id&account_id=eq.${sub}`)
const org = me.organization_id
await restWrite(admin, 'DELETE', 'events?title=like.E2E%20Fahrt*')
await restWrite(admin, 'DELETE', 'groups?name=eq.E2E%20Fahrtengruppe')
const [group] = await restWrite(admin, 'POST', 'groups', { organization_id: org, name: 'E2E Fahrtengruppe' })
const [kid] = await restWrite(admin, 'POST', 'persons', { organization_id: org, first_name: 'Kira', last_name: 'E2E Kind' })
await restWrite(admin, 'POST', 'group_memberships', [
  { organization_id: org, group_id: group.id, person_id: me.id, function: 'leader' },
  { organization_id: org, group_id: group.id, person_id: kid.id, function: 'member' },
])
const start = new Date(Date.now() + 3_600_000).toISOString()
const [event] = await restWrite(admin, 'POST', 'events', { organization_id: org, title: 'E2E Fahrt mit Vorfällen', starts_at: start })
await restWrite(admin, 'POST', 'event_groups', { organization_id: org, event_id: event.id, group_id: group.id })

await leader.goto(`${APP}/termine/${event.id}`)
await leader.locator('[data-test=offline-save]').click()
await leader.locator('[data-test=offline-saved]').waitFor({ timeout: 20_000 })
await leader.locator('[data-test=offline-open]').click()
await leader.locator('[data-test=offline-title]').waitFor()

console.log('1. Offline: Kira is there, an incident is noted')
const context = leader.context()
await context.setOffline(true)
await leader.locator('[data-test=offline-tab-attendance]').click()
const row = leader.locator('[data-test=offline-attendance]', { hasText: 'Kira' })
await row.getByRole('checkbox').check()
await row.getByText('wartet auf Verbindung').waitFor()
check(true, 'the attendance waits')
await leader.locator('[data-test=offline-tab-incidents]').click()
await leader.locator('[data-test=offline-incident-add]').click()
const d = leader.locator('[data-test=incident-dialog]')
await d.locator('[data-test=incident-person] input').fill('Kira')
await leader.locator('.v-overlay--active .v-list-item', { hasText: 'Kira E2E Kind' }).click()
await d.locator('[data-test=incident-text] textarea').first().fill(NOTE)
await d.locator('[data-test=incident-save]').click()
const incident = leader.locator('[data-test=offline-incident]', { hasText: NOTE })
await incident.waitFor()
check((await incident.innerText()).includes('wartet auf Verbindung') && (await incident.innerText()).includes('Kira E2E Kind'), 'the incident waits, with whom')
await leader.locator('[data-test=outbox-banner]').waitFor()
check(/2 Änderungen .*warten auf eine Verbindung/.test(await leader.locator('[data-test=outbox-count]').innerText()), 'the banner counts two waiting changes')
const outbox = await leader.evaluate(() => new Promise(resolve => {
  const r = indexedDB.open('sms-offline')
  r.onsuccess = () => {
    const all = r.result.transaction('outbox').objectStore('outbox').getAll()
    all.onsuccess = () => {
      resolve({ count: all.result.length, text: all.result.map(o => new TextDecoder().decode(o.data)).join('') + JSON.stringify(all.result.map(o => ({ ...o, data: null }))) })
      r.result.close()
    }
  }
}))
check(outbox.count === 2 && !outbox.text.includes('Zecke') && !outbox.text.includes(kid.id), 'the outbox holds them encrypted')
await shot(leader, '58-waiting')

console.log('2. Back online, they are sent by themselves')
await context.setOffline(false)
await leader.locator('[data-test=outbox-banner]').waitFor({ state: 'detached', timeout: 40_000 })
const attendance = await rest(admin, `event_attendance?event_id=eq.${event.id}&person_id=eq.${kid.id}&select=attended`)
check(attendance.length === 1 && attendance[0].attended, 'the attendance is on the server')
const stored = await rest(leader, `event_incidents?event_id=eq.${event.id}&select=note,person_id,person_name`)
check(stored.length === 1 && stored[0].note.startsWith('enc:v1:') && stored[0].person_id === kid.id, 'the incident is stored sealed, with the person')
const listed = await apiCall(leader, 'GET', `/api/offline/events/${event.id}/incidents`)
check(listed.length === 1 && listed[0].text === NOTE, 'and reads back for the leader')
check(await leader.getByText('wartet auf Verbindung').count() === 0, 'nothing waits any more')
const adminRead = await rest(admin, `event_incidents?event_id=eq.${event.id}&select=id`)
check(adminRead.length === 0, 'a role with every right but no group of the event does not read it')

console.log('3. On the event page, the leaders see the incidents')
await leader.goto(`${APP}/termine/${event.id}`)
await leader.locator('[data-test=event-incidents]').getByText(NOTE).waitFor()
check(true, 'the incident card lists it')

console.log('4. Locked when the connection comes back: the banner asks for the passkey')
await leader.goto(`${APP}/offline`)
await leader.locator(`[data-test=offline-bundle-${event.id}]`).click()
await leader.locator('[data-test=offline-unlock]').click()
await leader.locator('[data-test=offline-title]').waitFor()
await context.setOffline(true)
await leader.locator('[data-test=offline-tab-attendance]').click()
await leader.locator('[data-test=offline-attendance]', { hasText: 'Kira' }).getByRole('checkbox').uncheck()
await leader.locator('[data-test=offline-lock]').click()
await context.setOffline(false)
await leader.locator('[data-test=outbox-unlock]').waitFor({ timeout: 40_000 })
check(true, 'locked: "Entsperren und senden"')

console.log('5. Logging out with unsent changes asks first')
await leader.goto(`${APP}/kalender`)
await leader.locator('[data-test=outbox-banner]').waitFor()
await leader.getByRole('button', { name: 'Abmelden' }).click()
const ask = leader.locator('.v-overlay--active').getByText('Abmelden und Änderungen verwerfen?')
await ask.waitFor()
check(true, 'it warns before the changes are lost')
await leader.locator('.v-overlay--active').getByRole('button', { name: 'Abbrechen' }).click()

await leader.locator('[data-test=outbox-unlock]').click()
await leader.locator('[data-test=outbox-banner]').waitFor({ state: 'detached', timeout: 30_000 })
check((await rest(admin, `event_attendance?event_id=eq.${event.id}&person_id=eq.${kid.id}&select=attended`)).length === 0, 'unlocked, the untick is sent')

await restWrite(admin, 'DELETE', `events?id=eq.${event.id}`)
await restWrite(admin, 'DELETE', `groups?id=eq.${group.id}`)
await browser.close()
finish()
