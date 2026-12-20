// Mein Konto → Auf der Website (#276): a parent sees the child where the website would name it, agrees, picks the form, withdraws.
import { chromium } from 'playwright'
import { accounts, APP, check, finish, rest, restWrite, signIn } from './lib.mjs'

const browser = await chromium.launch()
const { page: admin } = await signIn(browser, accounts.admin)
const { page: parent } = await signIn(browser, accounts.parent)

const [child] = await rest(parent, 'persons?select=id,organization_id,first_name,last_name&external_ref=eq.person-h1-c1')
const [membership] = await rest(admin, `group_memberships?person_id=eq.${child.id}&function=eq.member&select=group_id,groups(name)`)
await restWrite(admin, 'POST', 'group_website', { organization_id: child.organization_id, group_id: membership.group_id, visible: true, show_members: true })

console.log('1. The card names the child and where it would appear')
await parent.goto(`${APP}/konto`)
const card = parent.locator('[data-test=website-consent]')
await card.waitFor({ timeout: 15_000 })
const row = card.locator(`[data-test="website-person-${child.first_name}"]`)
check(await row.getByText(`Mitglied · ${membership.groups.name}`).count() === 1, 'where the child would appear')
check((await row.locator('[data-test=website-preview]').innerText()).includes('kein Name'), 'without consent: no name')

console.log('2. Agree and choose the form')
await row.locator('[data-test=website-consent-switch] input').check()
await parent.waitForTimeout(500)
await row.locator('[data-test=website-name-format]').click()
await parent.getByRole('option', { name: `${child.first_name} ${child.last_name}` }).click()
await parent.waitForTimeout(500)
check((await row.locator('[data-test=website-preview]').innerText()).includes(`„${child.first_name} ${child.last_name}“`), 'the preview shows the full name')
let [stored] = await rest(parent, `person_website?person_id=eq.${child.id}&select=consent,name_format`)
check(stored?.consent === true && stored.name_format === 'full', 'consent and form are stored', JSON.stringify(stored))

console.log('3. Withdraw')
await row.locator('[data-test=website-consent-switch] input').uncheck()
await parent.waitForTimeout(500)
;[stored] = await rest(parent, `person_website?person_id=eq.${child.id}&select=consent`)
check(stored.consent === false, 'withdrawn')
await parent.reload()
await card.waitFor()
check(!(await card.locator(`[data-test="website-person-${child.first_name}"] [data-test=website-consent-switch] input`).isChecked()), 'and it stays withdrawn')

await restWrite(parent, 'DELETE', `person_website?person_id=eq.${child.id}`)
await restWrite(admin, 'DELETE', `group_website?group_id=eq.${membership.group_id}`)
await browser.close()
finish()
