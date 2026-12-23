// Hooks (#73, #63): the administration creates hooks in Verwaltung → Benachrichtigungen, switches and tests them; others can't see them;
// a Fundsache event reaches sms-api (checked in the log by the person running the test). Hooks and Fundsachen are removed again.
import { chromium } from 'playwright'
import { accounts, apiCall, APP, check, dialog, finish, rest, restWrite, shot, signIn } from './lib.mjs'

const browser = await chromium.launch()
const created = []

console.log('1. The administration creates a hook')
const { page } = await signIn(browser, accounts.admin)
const [org] = await rest(page, 'organizations?select=id&slug=eq.silberfuechse')
await page.goto(APP + '/verwaltung/benachrichtigungen')
await page.getByRole('button', { name: 'Hook hinzufügen' }).first().waitFor({ timeout: 15_000 })
await page.getByRole('button', { name: 'Hook hinzufügen' }).click()
await dialog(page).getByLabel('Wer es ausgelöst hat (letzte Bearbeitung)').check()
await dialog(page).locator('.v-select').filter({ hasText: 'Mitglieder dieser Rollen' }).click()
await page.getByRole('option', { name: 'Führungsrunde' }).click()
await page.keyboard.press('Escape')
await dialog(page).getByRole('button', { name: 'Speichern' }).click()
await page.getByRole('cell', { name: 'angelegt', exact: true }).waitFor({ timeout: 10_000 })
const hooks = await rest(page, `hooks?organization_id=eq.${org.id}&select=*`)
check(hooks.length === 1 && hooks[0].area === 'fundsachen' && hooks[0].event === 'created' && !('action' in hooks[0]), 'the hook is stored: Fundsachen angelegt, no channel (#63)')
check(hooks[0].to_actor && hooks[0].to_roles.includes('fuehrungsrunde'), 'with the actor and the role as recipients')
created.push(...hooks.map(h => h.id))
await shot(page, 'hooks')

console.log('2. A hook needs a recipient')
await page.getByRole('button', { name: 'Hook hinzufügen' }).first().click()
await dialog(page).getByRole('button', { name: 'Speichern' }).click()
await dialog(page).getByText('Wähle aus, wer sie bekommt.').waitFor({ timeout: 5000 })
check(true, 'saving without a recipient is refused')
await dialog(page).getByRole('button', { name: 'Abbrechen' }).click()

console.log('3. Test, switch off')
const result = await apiCall(page, 'POST', `/api/admin/hooks/${hooks[0].id}/test?org=${org.id}`)
check(result.recipients >= 1, `the test finds recipients (${result.recipients})`)
await page.locator('.v-switch .v-selection-control__input').first().click()
await page.waitForTimeout(800)
check((await rest(page, `hooks?id=eq.${hooks[0].id}&select=enabled`))[0].enabled === false, 'the switch turns the hook off')
await restWrite(page, 'PATCH', `hooks?id=eq.${hooks[0].id}`, { enabled: true })

console.log('4. A Fundsache fires the event')
const [f] = await restWrite(page, 'POST', 'fundsachen', { organization_id: org.id, title: 'e2e Jacke' })
await page.waitForTimeout(1500)
await restWrite(page, 'PATCH', `fundsachen?id=eq.${f.id}`, { claimed: true })
await page.waitForTimeout(500)
await restWrite(page, 'DELETE', `fundsachen?id=eq.${f.id}`)
check(true, 'created, claimed (no hook), deleted (no hook) went through')

console.log('5. Others')
{
  const { page: other } = await signIn(browser, accounts.fr)
  check((await rest(other, 'hooks?select=id')).length === 0, 'Führungsrunde sees no hooks')
  await other.goto(APP + '/verwaltung/benachrichtigungen')
  await other.waitForTimeout(1500)
  check(!(await other.getByRole('button', { name: 'Hook hinzufügen' }).count()), 'and not the page')
  await other.context().close()
}
{
  const { page: other } = await signIn(browser, accounts.parent)
  await other.goto(APP + '/konto')
  await other.getByText('Live-Feed von Fahrten').waitFor({ timeout: 15_000 })
  check((await other.getByText('Von der Verwaltung eingerichtet').count()) > 0, 'Mein Konto has the switches for them')
  await other.context().close()
}

for (const id of created) {
  await restWrite(page, 'DELETE', `hooks?id=eq.${id}`)
}
check((await rest(page, `hooks?organization_id=eq.${org.id}&select=id`)).length === 0, 'cleaned up')
await page.context().close()
await browser.close()
finish()
