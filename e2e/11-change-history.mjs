// Change history: the dialog on the member and event page (who, when, old -> new), sections only for
// those who may read them, the family sees the history of the child.
import { chromium } from 'playwright'
import { accounts, apiCall, APP, check, dialog, finish, rest, restWrite, shot, signIn } from './lib.mjs'

const browser = await chromium.launch()
const { page, errors } = await signIn(browser, accounts.stafue)
const [org] = await rest(page, 'organizations?select=id&slug=eq.silberfuechse')
const [kid] = await rest(page, 'persons?external_ref=eq.person-h1-c1&select=id,first_name,last_name,mobile')

console.log('1. Changes are recorded and shown')
const mobile = `0151 E2E ${Date.now() % 100_000}`
await restWrite(page, 'PATCH', `persons?id=eq.${kid.id}`, { mobile })
await page.goto(`${APP}/mitglieder/${kid.id}`)
await page.locator('[data-test=person-menu]').click()
await page.locator('.v-overlay--active .v-list-item', { hasText: 'Änderungen' }).click()
let d = dialog(page)
await d.locator('[data-test=audit-entry]').first().waitFor({ timeout: 15_000 })
check(await d.getByText('Mobil', { exact: true }).count() > 0 && await d.getByText(mobile).count() > 0, 'the mobile number shows with its new value')
check(await d.getByText('Stefan Stafü').count() > 0, 'and who changed it')
await shot(page, 'audit-member')
await d.getByRole('button', { name: 'Schließen' }).click()

console.log('2. An event')
const [event] = await restWrite(page, 'POST', 'events', {
  organization_id: org.id, title: 'E2E Historie', starts_at: new Date(Date.now() + 864e5).toISOString(),
})
await restWrite(page, 'PATCH', `events?id=eq.${event.id}`, { title: 'E2E Historie neu' })
await page.goto(`${APP}/termine/${event.id}`)
await page.getByRole('button', { name: 'Änderungen' }).click()
d = dialog(page)
await d.locator('[data-test=audit-entry]').first().waitFor({ timeout: 15_000 })
check(await d.getByText('E2E Historie neu').count() > 0 && await d.getByText('Titel', { exact: true }).count() > 0, 'the title change shows old and new')
check(await d.getByText('angelegt').count() > 0, 'and the creation')
await page.waitForTimeout(500)
await page.waitForTimeout(500)
await shot(page, 'audit-event')
await d.getByRole('button', { name: 'Schließen' }).click()
check(errors.length === 0, 'no request errors (stafue)', errors.join('; '))
await page.context().close()

console.log('3. Who sees what')
let bankBefore
{
  const { page: parent, errors: parentErrors } = await signIn(browser, accounts.parent)
  // the family writes the bank data (the Stammesführung has no bank.write); encrypted, so through sms-api
  const sensitive = await apiCall(parent, 'POST', '/api/sensitive/persons', { org: org.id, ids: [kid.id], sections: ['bank'], purpose: 'e2e' })
  bankBefore = sensitive.persons[kid.id]?.bank ?? null
  await apiCall(parent, 'PUT', `/api/sensitive/persons/${kid.id}/bank`, { data: { ...bankBefore, iban: 'DE00 E2E 0000' } })
  const [stored] = await rest(parent, `person_details?person_id=eq.${kid.id}&section=eq.bank&select=data`)
  check((stored?.data?.iban ?? '').startsWith('enc:v1:') && !JSON.stringify(stored).includes('E2E'), 'the database holds the IBAN only encrypted')
  await parent.goto(`${APP}/mitglieder/${kid.id}`)
  await parent.locator('[data-test=person-menu]').click()
  await parent.locator('.v-overlay--active .v-list-item', { hasText: 'Änderungen' }).click()
  const pd = dialog(parent)
  await pd.locator('[data-test=audit-entry]').first().waitFor({ timeout: 15_000 })
  check(await pd.getByText(mobile).count() > 0 && await pd.getByText('verschlüsselt', { exact: false }).count() > 0,
    'the parent sees the changes of the child, the bank change included')
  check(await pd.getByText('DE00 E2E 0000').count() === 0, 'but not the IBAN itself: the history keeps no sensitive values')
  await shot(parent, 'audit-parent')
  check(parentErrors.length === 0, 'no request errors (parent)', parentErrors.join('; '))
  await parent.context().close()

  const { page: fr, errors: frErrors } = await signIn(browser, accounts.fr)
  await fr.goto(`${APP}/mitglieder/${kid.id}`)
  await fr.locator('[data-test=person-menu]').click()
  await fr.locator('.v-overlay--active .v-list-item', { hasText: 'Änderungen' }).click()
  const frDialog = dialog(fr)
  await frDialog.locator('[data-test=audit-entry]').first().waitFor({ timeout: 15_000 })
  check(await frDialog.getByText(mobile).count() > 0, 'the Führungsrunde sees the general change')
  check(await frDialog.getByText('DE00 E2E 0000').count() === 0 && await frDialog.locator('.v-chip', { hasText: 'Bank' }).count() === 0,
    'but not the bank change')
  await fr.goto(`${APP}/termine/${event.id}`)
  check(await fr.getByRole('button', { name: 'Änderungen' }).count() === 0, 'no history button on events without events.write')
  check(frErrors.length === 0, 'no request errors (Führungsrunde)', frErrors.join('; '))
  await fr.context().close()
}

// leave the placeholder member as it was
{
  const { page: s2 } = await signIn(browser, accounts.parent)
  await restWrite(s2, 'PATCH', `persons?id=eq.${kid.id}`, { mobile: kid.mobile })
  await (bankBefore
    ? apiCall(s2, 'PUT', `/api/sensitive/persons/${kid.id}/bank`, { data: bankBefore })
    : restWrite(s2, 'DELETE', `person_details?person_id=eq.${kid.id}&section=eq.bank`))
  await s2.context().close()
}

await browser.close()
finish()
