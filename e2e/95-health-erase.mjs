// Gesundheitsangaben nach Widerruf auf einmal löschen (#122): der ganze Abschnitt geht, ein Eintrag im Protokoll ohne Werte,
// Notfallkontakte bleiben; ohne zweiten Faktor oder ohne Recht geht es nicht.
import { chromium } from 'playwright'
import { accounts, apiCall, APP, check, dialog, finish, rest, restWrite, signIn } from './lib.mjs'

const browser = await chromium.launch()
const { page, errors } = await signIn(browser, accounts.admin)
const [org] = await rest(page, 'organizations?select=id&limit=1')
const fields = await rest(page, `field_definitions?organization_id=eq.${org.id}&section=eq.health&active=is.true&select=key,type&order=sort`)
const text = fields.find(f => ['text', 'textarea'].includes(f.type))
check(Boolean(text), 'the organization has a text field for health', JSON.stringify(fields))
const [person] = await restWrite(page, 'POST', 'persons', { organization_id: org.id, first_name: 'Wilma', last_name: 'E2E Widerruf' })
await apiCall(page, 'PUT', `/api/sensitive/persons/${person.id}/health`, { data: { [text.key]: 'E2E Heuschnupfen' } })
await restWrite(page, 'POST', 'emergency_contacts', { organization_id: org.id, person_id: person.id, name: 'E2E Notfall', phone: '0123' })

console.log('1. Without a right or a second factor it is refused')
for (const who of ['other', 'nomfa']) {
  const s = await signIn(browser, accounts[who])
  const res = await s.page.evaluate(async id => {
    const key = Object.keys(localStorage).find(k => k.startsWith('oidc.user:'))
    const r = await fetch(`/api/sensitive/persons/${id}/health`, { method: 'DELETE', headers: { authorization: `Bearer ${JSON.parse(localStorage.getItem(key)).access_token}` } })
    return { status: r.status, body: await r.json().catch(() => ({})) }
  }, person.id)
  check(who === 'nomfa' ? res.body.code === 'mfa_required' : [403, 404].includes(res.status), `${who}: refused`, JSON.stringify(res))
  await s.page.context().close()
}
check((await rest(page, `person_details?person_id=eq.${person.id}&section=eq.health&select=person_id`)).length === 1, 'the data is still there')

console.log('2. The button on the member page erases the section')
await page.goto(`${APP}/mitglieder/${person.id}`)
const button = page.locator('[data-test=health-erase]')
await button.waitFor({ timeout: 15_000 })
await button.click()
await dialog(page).getByRole('button', { name: 'Löschen' }).click()
await page.getByText('Gesundheitsangaben gelöscht').first().waitFor({ timeout: 10_000 })
check((await rest(page, `person_details?person_id=eq.${person.id}&section=eq.health&select=person_id`)).length === 0, 'the row is gone')
check(await button.count() === 0, 'nothing left to erase: the button is gone')
check(!(await page.locator('.v-card:has(> .v-card-item .v-card-title:text-is("Gesundheit"))').innerText()).includes('Heuschnupfen'), 'the card shows nothing')
check((await rest(page, `emergency_contacts?person_id=eq.${person.id}&select=id`)).length === 1, 'the emergency contact stays')

console.log('3. One entry in the log, without values')
const log = await restWrite(page, 'POST', 'rpc/activity_entries', { org: org.id, q: 'E2E Widerruf', lim: 20 })
const erased = log.filter(e => e.action === 'sensitive.erase')
check(erased.length === 1 && erased[0].refs.person_id === person.id, 'a named entry', JSON.stringify(log.map(e => e.action)))
check(!JSON.stringify(erased[0]).includes('Heuschnupfen'), 'without the values')
check(!log.some(e => e.action === 'delete' && e.area === 'person_details'), 'and no second row change')

check(errors.length === 0, 'no request errors', errors.join(' / '))
await page.context().close()
await browser.close()
finish()
