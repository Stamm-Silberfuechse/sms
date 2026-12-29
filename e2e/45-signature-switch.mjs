// Verwaltung → Organisation: the signature at event registrations can be switched off (#205).
import { chromium } from 'playwright'
import { accounts, APP, check, finish, rest, restWrite, signIn } from './lib.mjs'

const browser = await chromium.launch()
const { page, errors } = await signIn(browser, accounts.stafue, { width: 1400, height: 900 })
const [org] = await rest(page, 'organizations?select=id&limit=1')
const [cal] = await rest(page, 'calendars?registration_enabled=eq.true&select=id&limit=1')
const [ev] = await restWrite(page, 'POST', 'events', {
  organization_id: org.id, calendar_id: cal.id, title: 'E2E Ohne Unterschrift', registration: true,
  starts_at: new Date(Date.now() + 30 * 864e5).toISOString(),
})
const slug = (await rest(page, `events?id=eq.${ev.id}&select=registration_slug`))[0].registration_slug
function post (body) {
  return page.evaluate(async ([slug, body]) => (await fetch(`/api/public/registrations/${slug}`, {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
  })).status, [slug, body])
}
function base (name) {
  return {
    contact: { name: 'E2E Kontakt', email: 'sms-e2e-nosig@example.invalid', phone: '' }, consent: true, comment: '',
    participants: [{ first_name: name, last_name: 'E2E-Ohne', birthday: '2014-02-02', diet: '', allergies: '', answers: {} }],
  }
}

async function setSwitch (on) {
  await page.goto(APP + '/verwaltung/organisation')
  const sw = page.locator('[data-test=signature-switch] input')
  await sw.waitFor({ timeout: 15_000 })
  // the form is filled once it is loaded (the save button is enabled then)
  await page.getByRole('button', { name: 'Speichern' }).first().waitFor({ state: 'visible' })
  await page.waitForFunction(() => ![...document.querySelectorAll('button')].some(b => b.textContent.trim() === 'Speichern' && b.disabled))
  if ((await sw.isChecked()) !== on) {
    await sw.click({ force: true })
    check((await sw.isChecked()) === on, `the switch is ${on ? 'on' : 'off'}`)
  }
  // the request itself, not a text that may already be on the page: the next registration must see the new setting
  const saved = page.waitForResponse(r => r.url().includes('/rest/v1/organizations') && r.request().method() === 'PATCH', { timeout: 10_000 })
  await page.getByRole('button', { name: 'Speichern' }).first().click()
  check((await saved).ok(), `the setting is saved (${on ? 'on' : 'off'})`)
}

console.log('1. On (default): a signature is required')
check(await post(base('Eins')) === 400, 'without a signature the registration is refused')

console.log('2. Off in the organization settings')
await setSwitch(false)
const anon = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: 'de-DE', timezoneId: 'Europe/Berlin' })
const p = await anon.newPage()
await p.goto(`${APP}/anmeldung/${slug}`)
await p.getByRole('textbox', { name: 'Vorname', exact: true }).first().fill('Zwei')
await p.getByRole('textbox', { name: 'Nachname', exact: true }).first().fill('E2E-Ohne')
await p.getByRole('combobox', { name: 'Geburtsdatum', exact: true }).first().fill('01.03.2015')
await p.getByLabel('Dein Name').fill('E2E Kontakt')
await p.getByLabel('E-Mail', { exact: true }).fill('sms-e2e-nosig@example.invalid')
await p.getByLabel('Ich bin einverstanden').check()
await p.getByRole('button', { name: 'Anmelden', exact: true }).click()
await p.getByText('Danke, die Anmeldung ist da!').waitFor({ timeout: 15_000 }).catch(async error => {
  await p.screenshot({ path: '/w/shots/signature-switch-fail.png', fullPage: true })
  await setSwitch(true)
  throw error
})
check(await p.locator('[data-test=signature-dialog]').count() === 0, 'no signature dialog, the registration is sent right away')
await anon.close()
check(await post(base('Drei')) === 200, 'the API takes a registration without a signature')
const submissions = await rest(page, `registration_submissions?event_id=eq.${ev.id}&select=id`)
const signatures = await rest(page, `registration_signatures?submission_id=in.(${submissions.map(s => s.id).join(',')})&select=submission_id`)
check(submissions.length === 2 && signatures.length === 0, 'two registrations, no signature stored', `${submissions.length}/${signatures.length}`)

console.log('3. On again')
await setSwitch(true)
const again = await post(base('Vier'))
check(again === 400, 'a signature is required again', String(again))

await restWrite(page, 'DELETE', `events?id=eq.${ev.id}`)
// the refused registrations above are deliberate
const unexpected = errors.filter(e => !e.includes('/api/public/registrations/'))
check(unexpected.length === 0, 'no console or request errors', unexpected.join(' | '))
await browser.close()
finish()
