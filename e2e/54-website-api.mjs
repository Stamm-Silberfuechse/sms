// Website-API (#275): Administration creates a token, a group goes on the website, a calendar too; the API names a child only after
// the parent agreed, never anything but the name; a revoked token gets nothing. Everything changed is put back.
import { chromium } from 'playwright'
import { accounts, APP, check, finish, rest, restWrite, signIn } from './lib.mjs'

const browser = await chromium.launch()
const { page: admin } = await signIn(browser, accounts.admin)
const { page: parent } = await signIn(browser, accounts.parent)

/** the API as the website calls it: only with the token */
function api (page, token, path = '/all') {
  return page.evaluate(async ([token, path]) => {
    const res = await fetch(`/api/website/v1${path}`, { headers: token ? { authorization: `Bearer ${token}` } : {} })
    return { status: res.status, body: await res.json() }
  }, [token, path])
}

console.log('1. A token in Verwaltung → Organisation → Website')
await admin.goto(`${APP}/verwaltung/organisation?tab=website`)
await admin.locator('[data-test=website-tokens]').waitFor()
check((await admin.locator('[data-test=website-api-url]').innerText()).endsWith('/api/website/v1'), 'the address of the API is shown')
await admin.locator('[data-test=token-add]').click()
await admin.locator('[data-test=token-name] input').fill('e2e Website')
await admin.getByRole('button', { name: 'Anlegen' }).click()
const created = admin.locator('[data-test=token-created]')
await created.waitFor()
const token = (await created.locator('[data-test=token-value]').innerText()).trim()
check(/^smsw_[\da-f]{64}$/.test(token), 'the token is shown once')
await created.getByRole('button', { name: 'Fertig' }).click()
check((await api(admin, '')).status === 401, 'without the token: nothing')
check((await api(admin, token)).status === 200, 'with it: the data')

console.log('2. A group on the website')
const [child] = await rest(parent, 'persons?select=id,organization_id,first_name,last_name,birthday&external_ref=eq.person-h1-c1')
const [membership] = await rest(admin, `group_memberships?person_id=eq.${child.id}&function=eq.member&select=group_id,groups(name)`)
const groupName = membership.groups.name
await admin.goto(`${APP}/gruppen?gruppe=${membership.group_id}`)
await admin.getByRole('button', { name: 'Gruppe bearbeiten' }).click()
const panel = admin.locator('[data-test=group-website]')
await panel.getByText('Website').click()
await admin.locator('[data-test=group-website-visible] input').check()
await admin.getByLabel('Mitglieder nennen (z. B. bei Roverrunden)').check()
await admin.locator('[data-test=group-website-meeting] input').fill('e2e Montag, 17:00–18:30')
await admin.getByRole('button', { name: 'Speichern' }).click()
await panel.waitFor({ state: 'hidden' })
let data = (await api(admin, token)).body
let group = data.groups.find(g => g.id === membership.group_id)
check(group?.name === groupName && group.meeting === 'e2e Montag, 17:00–18:30', 'the group with its meeting time', JSON.stringify(group))
check(!group.members.includes(child.first_name), 'without consent the child is not named')

console.log('3. The parent agrees for the child')
await restWrite(parent, 'POST', 'person_website', { organization_id: child.organization_id, person_id: child.id, consent: true, name_format: 'first' })
data = (await api(admin, token)).body
group = data.groups.find(g => g.id === membership.group_id)
check(group.members.includes(child.first_name), 'now the child is named, with the first name only')
const text = JSON.stringify(data)
check(!text.includes(child.last_name) && !(child.birthday && text.includes(child.birthday)) && !text.includes('@'),
  'no last name, birthday or e-mail address anywhere')
check(Object.keys(group).toSorted().join(',') === 'audience,description,former,founded,id,kind,leaders,meeting,members,name,parent_id,sort', 'the group has only website fields', Object.keys(group).join(','))

console.log('4. A calendar on the website')
const [calendar] = await rest(admin, 'calendars?select=id,name&order=sort&limit=1')
await admin.goto(`${APP}/verwaltung/organisation?tab=calendars`)
await admin.getByRole('listitem').filter({ hasText: calendar.name }).getByRole('button', { name: 'Bearbeiten' }).first().click()
await admin.locator('[data-test=calendar-on-website] input').check()
await admin.getByRole('button', { name: 'Speichern' }).click()
await admin.waitForTimeout(800)
check((await api(admin, token, '/calendars')).body.some(c => c.name === calendar.name), 'the calendar is offered to the website')
const events = (await api(admin, token, '/events?from=2020-01-01&to=2022-12-31')).body
check(events.every(e => Object.keys(e).toSorted().join(',') === 'all_day,calendar,end_time_unspecified,ends_at,groups,id,starts_at,title'), 'events carry only title, time, calendar and groups')
check((await api(admin, token, '/events?from=gestern')).status === 400, 'a bad date is refused')

console.log('5. Revoking the token')
await admin.goto(`${APP}/verwaltung/organisation?tab=website`)
const row = admin.locator('[data-test="token-e2e Website"]').filter({ has: admin.locator('[data-test=token-revoke]') }).first()
await row.locator('[data-test=token-revoke]').click()
await admin.getByRole('button', { name: 'Widerrufen' }).last().click()
await admin.waitForTimeout(800)
check((await api(admin, token)).status === 401, 'a revoked token gets nothing')

await restWrite(parent, 'DELETE', `person_website?person_id=eq.${child.id}`)
await restWrite(admin, 'DELETE', `group_website?group_id=eq.${membership.group_id}`)
await restWrite(admin, 'PATCH', `calendars?id=eq.${calendar.id}`, { on_website: false })
await browser.close()
finish()
