// Fahrtenmappe (#284): the direct leader of an event's group saves it on the device with a passkey (Chromium's virtual
// authenticator, with PRF), it is stored encrypted, opens only with the passkey, also offline, and is gone after revoking it in
// Mein Konto. A role with every right but no group sees no card; an authenticator without PRF gets a clear "not possible".
import { chromium } from 'playwright'
import { accessToken, accounts, apiCall, APP, check, finish, rest, restWrite, shot, signIn } from './lib.mjs'

const browser = await chromium.launch()
const ALLERGY = 'E2E Erdnüsse'
const PHONE = '0170 5550123'

/** a virtual passkey authenticator on the page's browser (fingerprint always confirmed) */
async function authenticator (page, { prf = true } = {}) {
  const cdp = await page.context().newCDPSession(page)
  await cdp.send('WebAuthn.enable')
  await cdp.send('WebAuthn.addVirtualAuthenticator', {
    options: { protocol: 'ctap2', transport: 'internal', hasResidentKey: true, hasUserVerification: true, isUserVerified: true, hasPrf: prf, automaticPresenceSimulation: true },
  })
}

const { page: admin } = await signIn(browser, accounts.admin)
const { page: leader } = await signIn(browser, accounts.parent)

console.log('0. A group led by the parent login, a child in it, an event starting today')
const sub = JSON.parse(Buffer.from((await accessToken(leader)).split('.', 2)[1], 'base64url').toString()).sub
const [me] = await rest(admin, `persons?select=id,organization_id&account_id=eq.${sub}`)
const org = me.organization_id
await restWrite(admin, 'DELETE', 'events?title=like.E2E%20Fahrt*')
await restWrite(admin, 'DELETE', 'groups?name=eq.E2E%20Fahrtengruppe')
const [group] = await restWrite(admin, 'POST', 'groups', { organization_id: org, name: 'E2E Fahrtengruppe' })
const [kid] = await restWrite(admin, 'POST', 'persons', { organization_id: org, first_name: 'Kira', last_name: 'E2E Kind', nickname: 'Funke', birthday: '2015-05-05', photo_consent: true })
await restWrite(admin, 'POST', 'group_memberships', [
  { organization_id: org, group_id: group.id, person_id: me.id, function: 'leader' },
  { organization_id: org, group_id: group.id, person_id: kid.id, function: 'member' },
])
await restWrite(admin, 'POST', 'emergency_contacts', { organization_id: org, person_id: kid.id, name: 'E2E Oma', relation: 'Großmutter', phone: PHONE })
const fields = await rest(admin, `field_definitions?select=key&organization_id=eq.${org}&section=eq.health&key=eq.allergies`)
check(fields.length === 1, 'the health section has an allergies field')
await apiCall(admin, 'PUT', `/api/sensitive/persons/${kid.id}/health`, { data: { allergies: ALLERGY } })
const start = new Date(Date.now() + 2 * 3_600_000).toISOString()
const end = new Date(Date.now() + 26 * 3_600_000).toISOString()
const [event] = await restWrite(admin, 'POST', 'events', { organization_id: org, title: 'E2E Fahrt ins Blaue', starts_at: start, ends_at: end, location: 'Zeltplatz' })
await restWrite(admin, 'POST', 'event_groups', { organization_id: org, event_id: event.id, group_id: group.id })

console.log('1. A role with every right but no group of the event: no card')
await admin.goto(`${APP}/termine/${event.id}`)
await admin.getByText('E2E Fahrt ins Blaue').first().waitFor()
await admin.waitForTimeout(1500)
check(await admin.locator('[data-test=offline-card]').count() === 0, 'no Fahrtenmappe for the administration')

console.log('2. Without PRF there is no Fahrtenmappe')
const { page: noPrf } = await signIn(browser, accounts.parent)
await authenticator(noPrf, { prf: false })
await noPrf.goto(`${APP}/termine/${event.id}`)
await noPrf.locator('[data-test=offline-save]').click()
await noPrf.locator('[data-test=offline-error]').waitFor()
check(/Schlüsselableitung/.test(await noPrf.locator('[data-test=offline-error]').innerText()), 'it says the device cannot')
check(await noPrf.locator('[data-test=offline-saved]').count() === 0, 'nothing saved')
await noPrf.context().close()

console.log('3. The leader saves it with a new passkey')
await authenticator(leader)
await leader.goto(`${APP}/termine/${event.id}`)
const card = leader.locator('[data-test=offline-card]')
await card.waitFor()
await card.locator('[data-test=offline-save]').click()
await card.locator('[data-test=offline-saved]').waitFor({ timeout: 20_000 })
check(/1 Personen|2 Personen/.test(await card.locator('[data-test=offline-saved]').innerText()), 'saved with its participants')
const stored = await leader.evaluate(() => new Promise(resolve => {
  const r = indexedDB.open('sms-offline')
  r.onsuccess = () => {
    const tx = r.result.transaction(['bundles', 'passkeys'])
    const bundles = tx.objectStore('bundles').getAll()
    const keys = tx.objectStore('passkeys').getAll()
    tx.oncomplete = () => {
      const text = bundles.result.map(b => new TextDecoder().decode(b.data)).join('') + JSON.stringify(bundles.result.map(b => ({ ...b, data: null, iv: null })))
      resolve({ count: bundles.result.length, passkeys: keys.result.length, text, keys: JSON.stringify(keys.result) })
    }
  }
}))
check(stored.count === 1 && stored.passkeys === 1, 'one bundle and the passkey id on the device')
check(!stored.text.includes('Erdnüsse') && !stored.text.includes('Kira') && !stored.text.includes(PHONE), 'names, health and phones only encrypted')
check(!/secret|prf/i.test(stored.keys), 'the passkey\'s secret is not stored')
const logged = (await rest(admin, 'rpc/activity_entries?' + new URLSearchParams({ org, q: 'Fahrt ins Blaue', lim: '10' })))
  .filter(e => e.action === 'offline.download')
check(logged.length === 1, 'the download is in the log', JSON.stringify(logged).slice(0, 300))

console.log('4. It opens: participants with health and whom to call')
await card.locator('[data-test=offline-open]').click()
await leader.locator('[data-test=offline-title]').waitFor()
const kira = leader.locator('[data-test=offline-participant]', { hasText: 'Kira' })
check(await kira.count() === 1, 'the child is in it')
check((await kira.innerText()).includes('Erdnüsse'), 'the allergy is marked in the list')
await kira.click()
const person = leader.locator('[data-test=offline-person]')
await person.waitFor()
check(await person.locator('[data-test=offline-emergency]', { hasText: PHONE }).count() === 1, 'the emergency contact with the phone')
check(await person.locator(`a[href="tel:01705550123"]`).count() === 1, 'callable')
check(await person.locator('[data-test=offline-health]', { hasText: ALLERGY }).count() === 1, 'the allergy in full')
await shot(leader, '57-person')
await leader.keyboard.press('Escape')

console.log('5. Locked, it needs the passkey again; offline too')
await leader.locator('[data-test=offline-lock]').click()
await leader.locator('[data-test=offline-locked]').waitFor()
check(await leader.getByText('Erdnüsse').count() === 0, 'locked: nothing readable')
await leader.context().setOffline(true)
await leader.goto(`${APP}/offline`)
await leader.locator('[data-test=offline-bundles]').waitFor({ timeout: 20_000 })
await leader.locator(`[data-test=offline-bundle-${event.id}]`).click()
await leader.locator('[data-test=offline-unlock]').click()
await leader.locator('[data-test=offline-title]').waitFor()
check((await leader.locator('[data-test=offline-participant]', { hasText: 'Kira' }).innerText()).includes('Erdnüsse'), 'opened offline with the passkey')
await shot(leader, '57-offline')
await leader.context().setOffline(false)

console.log('6. Revoked in Mein Konto, the device deletes it')
await leader.goto(`${APP}/konto`)
const mine = leader.locator('[data-test=my-offline-bundles]')
await mine.waitFor({ timeout: 20_000 })
await mine.locator('[data-test=my-offline-revoke]').first().click()
await leader.locator('.v-overlay--active').getByRole('button', { name: 'Sperren' }).click()
await mine.getByText('gesperrt').first().waitFor()
await leader.goto(`${APP}/offline`)
await leader.locator('[data-test=offline-bundles-empty]').waitFor()
check(true, 'nothing left on the device')

console.log('7. Logout deletes everything offline')
await leader.goto(`${APP}/termine/${event.id}`)
await leader.locator('[data-test=offline-save]').click()
await leader.locator('[data-test=offline-saved]').waitFor({ timeout: 20_000 })
// the snackbar of saving must not be in the way
await leader.locator('.v-snackbar').waitFor({ state: 'hidden', timeout: 15_000 }).catch(() => {})
await leader.getByRole('button', { name: 'Abmelden' }).click()
await leader.waitForURL(url => !url.pathname.startsWith('/termine'), { timeout: 30_000, waitUntil: 'commit' })
await leader.goto(`${APP}/anmelden`)
const left = await leader.evaluate(async () => (await indexedDB.databases()).map(d => d.name))
check(!left.includes('sms-offline'), 'no offline database after logout', left.join(', '))

await restWrite(admin, 'DELETE', `events?id=eq.${event.id}`)
await restWrite(admin, 'DELETE', `groups?id=eq.${group.id}`)
await browser.close()
finish()
