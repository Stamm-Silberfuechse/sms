// Mitgliedsnummer (#132, #134): die Datenbank vergibt sie, sobald eine Person Mitglied wird, danach ist sie fest; im Dialog nur Anzeige.
import { chromium } from 'playwright'
import { accounts, APP, check, dialog, finish, rest, restWrite, signIn } from './lib.mjs'

const browser = await chromium.launch()
const { page, errors } = await signIn(browser, accounts.admin)
const [org] = await rest(page, 'organizations?select=id&limit=1')

console.log('1. Creating a member gives the next number, bringing one along is refused')
const [member] = await restWrite(page, 'POST', 'persons', { organization_id: org.id, first_name: 'Nora', last_name: 'E2E Nummer' })
check(Number.isInteger(member.member_no) && member.member_no > 0, 'a positive number', String(member.member_no))
const refused = async (method, path, body) => restWrite(page, method, path, body).then(() => '', error => error.message)
check((await refused('POST', 'persons', { organization_id: org.id, first_name: 'Eigen', last_name: 'E2E Nummer', member_no: 99_999 })).includes('42501'),
  'no own number when creating')
const [parent] = await restWrite(page, 'POST', 'persons', { organization_id: org.id, first_name: 'Paul', last_name: 'E2E Nummer', status: 'none' })
check(parent.member_no === null, 'a person created without membership gets none')
await restWrite(page, 'PATCH', `persons?id=eq.${parent.id}`, { status: 'active' })
const joined = (await rest(page, `persons?id=eq.${parent.id}&select=member_no`))[0].member_no
check(joined > member.member_no, 'and the next one when joining later', String(joined))
await restWrite(page, 'PATCH', `persons?id=eq.${parent.id}`, { status: 'none' })
check((await rest(page, `persons?id=eq.${parent.id}&select=member_no`))[0].member_no === joined, 'which stays when leaving the membership')

console.log('2. Nobody changes it, not even the administration')
check((await refused('PATCH', `persons?id=eq.${member.id}`, { member_no: member.member_no + 1000 })).includes('42501'), 'changing is refused')
check((await refused('PATCH', `persons?id=eq.${member.id}`, { member_no: null })).includes('42501'), 'removing is refused')

errors.length = 0 // the refusals above were deliberate

console.log('3. The dialog shows it read-only and still saves')
await page.goto(`${APP}/mitglieder/${member.id}`)
await page.getByRole('button', { name: 'Allgemein bearbeiten' }).click()
const field = dialog(page).getByLabel('Mitgliedsnummer')
await field.waitFor()
check(await field.getAttribute('readonly') !== null, 'the field is read-only')
check(await field.inputValue() === String(member.member_no), 'and shows the number')
await dialog(page).getByLabel('Fahrtenname').fill('E2E Nummernfuchs')
await dialog(page).getByRole('button', { name: 'Speichern' }).click()
await page.getByText('Gespeichert').first().waitFor({ timeout: 10_000 })
const [after] = await rest(page, `persons?id=eq.${member.id}&select=member_no,nickname`)
check(after.nickname === 'E2E Nummernfuchs' && after.member_no === member.member_no, 'saved, number unchanged', JSON.stringify(after))

for (const p of [member, parent]) {
  await restWrite(page, 'DELETE', `persons?id=eq.${p.id}`)
}
check(errors.length === 0, 'no request errors', errors.join(' / '))
await page.context().close()
await browser.close()
finish()
