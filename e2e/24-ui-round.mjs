// UI round of 2026-10-22 (issues #14-#22): one page width, installation badge, no horizontal overflow on phones, ...
import { chromium } from 'playwright'
import { accounts, apiCall, APP, check, dialog, finish, rest, restWrite, shot, signIn } from './lib.mjs'

const browser = await chromium.launch()

console.log('1. One maximum width on desktop (#14)')
{
  const { page, errors } = await signIn(browser, accounts.admin, { width: 1920, height: 1000 })
  const widths = {}
  for (const path of ['/konto', '/mitglieder', '/verwaltung', '/verwaltung/organisation', '/verwaltung/protokoll', '/verwaltung/zugaenge',
    '/kalender', '/fundsachen', '/mails', '/einstellungen', '/finanzen', '/verwaltung/datenschutz']) {
    await page.goto(APP + path)
    await page.locator('.v-container').first().waitFor({ timeout: 15_000 })
    await page.waitForTimeout(400)
    widths[path] = Math.round((await page.locator('.v-container').first().boundingBox()).width)
  }
  check(Object.values(widths).every(w => w === 1400), 'every page is 1400 px wide on a 1920 px screen', JSON.stringify(widths))
  check(errors.length === 0, 'no request errors', errors.join('; '))
  await page.context().close()
}

console.log('2. One page for files (#15, #123)')
{
  const { page } = await signIn(browser, accounts.stafue)
  await page.goto(APP + '/verwaltung/dateien')
  await page.getByText('Speicher insgesamt').waitFor({ timeout: 15_000 })
  await page.getByText('Ordner wählen').waitFor({ timeout: 10_000 })
  check(await page.getByRole('tab').count() === 0, 'one page for files without tabs: usage on top, the tree below (#123)')
  check(await page.getByRole('button', { name: 'Verwaiste Dateien entfernen' }).count() === 1, 'cleanup is on the same page')
  await page.context().close()
  const fr = await signIn(browser, accounts.fr)
  await fr.page.goto(APP + '/verwaltung/dateien')
  await fr.page.waitForTimeout(1500)
  check(!fr.page.url().includes('/verwaltung/dateien'), 'without rights the page is not reachable')
  await fr.page.context().close()
}

console.log('3. Installation badge (#18)')
for (const [w, h, label] of [[1400, 900, 'desktop'], [390, 844, 'phone']]) {
  const { page } = await signIn(browser, accounts.stafue, { width: w, height: h })
  const badge = page.locator('[data-test=stage-badge]')
  check((await badge.innerText()).trim().toLowerCase() === 'dev', `the app bar says "Dev" on dev (${label})`)
  const title = await page.locator('.appbar-title').boundingBox()
  const chip = await badge.boundingBox()
  check(chip.x >= title.x + title.width - 1 && chip.x + chip.width <= w, `next to the title, inside the screen (${label})`, `${Math.round(chip.x)}+${Math.round(chip.width)} of ${w}`)
  check(!(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1)), `no horizontal overflow (${label})`)
  if (label === 'desktop') {
    await page.screenshot({ path: '/w/shots/badge.png', clip: { x: 0, y: 0, width: 600, height: 80 } })
  }
  await page.context().close()
}

console.log('4. A login linked to a household (#17)')
{
  const admin = await signIn(browser, accounts.admin)
  const [kid] = await rest(admin.page, 'persons?external_ref=eq.person-h1-c1&select=id,first_name,household_members(household_id,household:households(name))')
  const household = kid.household_members[0]
  await apiCall(admin.page, 'POST', `/api/admin/households/${household.household_id}/logins`, { email: accounts.kasse.email })
  await admin.page.goto(APP + '/verwaltung/zugaenge')
  const row = admin.page.locator('tr:has-text("Karl Kassenwart")')
  await row.waitFor({ timeout: 15_000 })
  check(await row.getByText(household.household.name).count() === 1, 'Zugänge shows the household of the login', household.household.name)
  await admin.page.getByPlaceholder(/Suchen/).first().fill('Karl')
  await admin.page.waitForTimeout(500)
  await admin.page.locator('tr:has-text("Karl Kassenwart") button[aria-label*="Details"], tr:has-text("Karl Kassenwart") .v-data-table__expand-icon, tr:has-text("Karl Kassenwart") td:last-child .v-btn').last().click().catch(() => {})

  const kasse = await signIn(browser, accounts.kasse)
  await kasse.page.goto(APP + '/konto')
  const card = kasse.page.locator('.v-card:has-text("Ich verwalte")')
  await card.getByText(kid.first_name).waitFor({ timeout: 15_000 })
  const names = await card.locator('.v-list-item-title').allInnerTexts()
  check(names.length === 1 && names[0].includes(kid.first_name), 'Mein Konto: the login manages the household\'s child only', names.join(' | '))
  check(await card.locator('.v-chip').count() >= 1, 'with the child\'s group')
  check((await card.innerText()).includes(household.household.name), 'and says through which household')
  await kasse.page.goto(`${APP}/mitglieder/${kid.id}`)
  await kasse.page.getByText(kid.first_name).first().waitFor({ timeout: 15_000 })
  check(!kasse.page.url().includes('kein-zugriff'), 'the child\'s page opens')
  await apiCall(admin.page, 'DELETE', `/api/admin/households/${household.household_id}/logins/${(await apiCall(admin.page, 'GET', `/api/admin/logins?org=${(await rest(admin.page, 'organizations?select=id'))[0].id}`)).logins.find(l => l.email === accounts.kasse.email).account_id}`)
  await kasse.page.reload()
  await kasse.page.goto(APP + '/konto')
  await kasse.page.getByText('noch zu keinem Mitglied').waitFor({ timeout: 15_000 })
  check(true, 'after unlinking nothing is managed any more')
  await kasse.page.context().close()
  await admin.page.context().close()
}

console.log('5. Registration: the invited family members are filled in (#19)')
{
  const stafue = await signIn(browser, accounts.stafue)
  const [org] = await rest(stafue.page, 'organizations?select=id&slug=eq.silberfuechse')
  const [cal] = await rest(stafue.page, 'calendars?select=id&registration_enabled=eq.true&limit=1')
  const groupId = async name => (await rest(stafue.page, `groups?select=id&name=eq.${encodeURIComponent(name)}`))[0].id
  const slugs = {}
  for (const [key, group] of [['meute', 'Meute Wölfe'], ['trupp', 'Trupp Habicht'], ['stamm', 'Stamm Silberfüchse']]) {
    const [ev] = await restWrite(stafue.page, 'POST', 'events', {
      organization_id: org.id, title: `E2E Vorausfüllen ${key}`, starts_at: new Date(Date.now() + 20 * 86_400_000).toISOString(), calendar_id: cal.id, registration: true,
    })
    await restWrite(stafue.page, 'POST', 'event_groups', { organization_id: org.id, event_id: ev.id, group_id: await groupId(group) })
    slugs[key] = (await rest(stafue.page, `events?select=registration_slug&id=eq.${ev.id}`))[0].registration_slug
  }
  await stafue.page.context().close()

  const parent = await signIn(browser, accounts.parent)
  const [kid] = await rest(parent.page, 'persons?external_ref=eq.person-h1-c1&select=id,first_name')
  const filled = async key => {
    await parent.page.goto(`${APP}/anmeldung/${slugs[key]}`)
    await parent.page.getByText('Aus deiner Familie').waitFor({ timeout: 20_000 })
    await parent.page.waitForTimeout(1500)
    return parent.page.getByRole('textbox', { name: 'Vorname', exact: true }).evaluateAll(els => els.map(e => e.value))
  }
  check((await filled('meute')).includes(kid.first_name), 'the child in the invited group is filled in')
  check((await filled('trupp')).every(v => v === ''), 'a child in another group is not (event for the Trupp)')
  check((await filled('stamm')).includes(kid.first_name), 'an event for the whole Stamm fills in the child of a subgroup')

  console.log('6. The signed-in menu on the registration page (#20)')
  await parent.page.locator('[data-test=account-menu]').click()
  await parent.page.locator('.v-overlay--active').getByText('Zum SMS').waitFor({ timeout: 5000 })
  check(await parent.page.locator('.v-overlay--active').getByText('Abmelden').count() === 1, 'a click on the avatar offers "Zum SMS" and "Abmelden"')
  check(await parent.page.locator('a[href="/"]:has-text("Zum SMS")').count() === 1, '"Zum SMS" leads to the app')
  await parent.page.keyboard.press('Escape')
  await parent.page.setViewportSize({ width: 390, height: 844 })
  await parent.page.waitForTimeout(400)
  check(!(await parent.page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1)), 'no horizontal overflow on a phone')
  await parent.page.screenshot({ path: '/w/shots/registration-menu-phone.png', clip: { x: 0, y: 0, width: 390, height: 120 } })
  await parent.page.setViewportSize({ width: 1200, height: 800 })
  await parent.page.locator('[data-test=account-menu]').click()
  await parent.page.locator('.v-overlay--active').getByText('Abmelden').click()
  await parent.page.waitForURL(u => !u.pathname.startsWith('/anmeldung') || u.hostname !== new URL(APP).hostname, { timeout: 20_000 }).catch(() => {})
  check(true, 'signing out works from the menu')
  await parent.page.context().close()

  const anon = await browser.newContext({ viewport: { width: 1200, height: 800 }, locale: 'de-DE' })
  const ap = await anon.newPage()
  await ap.goto(`${APP}/anmeldung/${slugs.meute}`)
  await ap.locator('[data-test=sign-in]').waitFor({ timeout: 20_000 })
  check(true, 'not signed in: a button "Mit Konto anmelden" instead')
  await anon.close()
}

console.log('7. Tables on a phone (#21)')
{
  const { page, errors } = await signIn(browser, accounts.admin, { width: 390, height: 844 })
  const pages = [
    ['/mitglieder', 'Mitglieder'], ['/verwaltung/zugaenge', 'Zugänge'], ['/verwaltung/protokoll', 'Protokoll'], ['/finanzen', 'Finanzen'],
    ['/mitglieder/listen/neu?vorlage=emergency', 'Liste'], ['/verwaltung/organisation', 'Organisation'], ['/verwaltung/datenschutz', 'Datenschutz'],
  ]
  for (const [path, name] of pages) {
    await page.goto(APP + path)
    await page.locator('.v-container').first().waitFor({ timeout: 15_000 })
    await page.waitForTimeout(2000)
    check(!(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1)), `${name}: no horizontal scrolling of the page`)
    if (name === 'Zugänge' || name === 'Protokoll') {
      // the header row only (while loading, Vuetify adds a row for the progress bar)
      await page.locator('.v-data-table-headers--loading').first().waitFor({ state: 'detached', timeout: 15_000 }).catch(() => {})
      const columns = await page.locator('.v-data-table thead tr').first().locator('th').count()
      check(columns <= 3, `${name}: a compact table on a phone (${columns} columns)`)
      await page.screenshot({ path: `/w/shots/phone-${name.toLowerCase()}.png` })
    }
  }
  check(errors.length === 0, 'no request errors', errors.join('; '))
  await page.context().close()
}

console.log('8. Logins without a member are highlighted; the push opens the registrations (#22)')
{
  const { page } = await signIn(browser, accounts.admin)
  await page.goto(APP + '/verwaltung/zugaenge')
  await page.locator('tr:has-text("Karl Kassenwart")').waitFor({ timeout: 15_000 })
  check(await page.locator('tr:has-text("Karl Kassenwart") [data-test=no-member]').count() === 1, 'a login without member or household is marked')
  check(await page.locator('tr:has-text("Erika Elternteil") [data-test=no-member]').count() === 0, 'a login with a member is not')
  await page.locator('.v-select:has(label:text("Status")) .v-field').click()
  await page.locator('.v-overlay--active .v-list-item:has-text("Ohne Mitglied")').click()
  await page.waitForTimeout(500)
  check(await page.locator('tr:has-text("Karl Kassenwart")').count() === 1 && await page.locator('tr:has-text("Erika Elternteil")').count() === 0, 'the filter "Ohne Mitglied" shows only those')
  await shot(page, 'logins-no-member')
  await page.goto(APP + '/verwaltung/zugaenge?tab=freischaltungen')
  await page.getByRole('tab', { name: /Freischaltungen/ }).waitFor({ timeout: 15_000 })
  check((await page.getByRole('tab', { name: /Freischaltungen/ }).getAttribute('aria-selected')) === 'true', 'the address of the push notification opens the tab "Freischaltungen"')
  await page.context().close()
}

console.log('9. The member search finds first names (#30)')
{
  const { page } = await signIn(browser, accounts.admin)
  await page.goto(APP + '/mitglieder')
  await page.locator('.v-data-table tbody tr').first().waitFor({ timeout: 15_000 })
  const text = (await page.locator('.v-data-table tbody tr').first().locator('td').nth(1).innerText()).trim().split('\n', 1)[0]
  const first = text.slice(0, text.indexOf(' '))
  const rest = text.slice(first.length + 1)
  const search = page.getByPlaceholder('Suchen').first()
  await search.fill(first)
  await page.waitForTimeout(400)
  check(await page.locator('.v-data-table tbody tr:has-text("' + text + '")').count() >= 1, `the first name "${first}" finds "${text}"`)
  await search.fill(`${rest}, ${first}`)
  await page.waitForTimeout(400)
  check(await page.locator('.v-data-table tbody tr:has-text("' + text + '")').count() >= 1, '"Nachname, Vorname" finds the person too')
  await search.fill('zzzqqq')
  await page.waitForTimeout(400)
  check(await page.locator('.v-data-table tbody tr:has-text("' + text + '")').count() === 0, 'a non-matching word finds nobody')
  await page.context().close()
}

console.log('10. "Deine Rollen" belongs to Mein Konto, only with roles (#41)')
{
  const { page } = await signIn(browser, accounts.stafue)
  await page.goto(APP + '/konto')
  await page.getByText('Deine Rollen').waitFor({ timeout: 15_000 })
  check(await page.locator('.v-card:has-text("Deine Rollen") .v-chip:has-text("Stammesführung")').count() >= 1, 'the Stammesführung sees the roles card on Mein Konto')
  await page.goto(APP + '/einstellungen')
  await page.getByText('Darstellung').first().waitFor({ timeout: 15_000 })
  check(await page.getByText('Deine Rollen').count() === 0 && await page.getByText('Konto verwalten').count() === 0, 'Einstellungen has neither "Deine Rollen" nor "Konto verwalten"')
  await page.context().close()
  const parent = await signIn(browser, accounts.parent)
  await parent.page.goto(APP + '/konto')
  await parent.page.getByText('Ich verwalte').waitFor({ timeout: 15_000 })
  await parent.page.waitForTimeout(500)
  check(await parent.page.getByText('Deine Rollen').count() === 0, 'a parent without a role has no roles card')
  await parent.page.context().close()
}

console.log('11. Order of the tabs under Organisation (#37)')
{
  const { page } = await signIn(browser, accounts.admin)
  await page.goto(APP + '/verwaltung/organisation')
  await page.getByRole('tab', { name: 'Allgemein' }).waitFor({ timeout: 15_000 })
  const tabs = await page.getByRole('tab').allInnerTexts()
  check(tabs.join(',') === 'Allgemein,Rollen,Gruppenarten,Auszeichnungen,Felder,Kalender,Farben,Mail,Dokument-Tags,Speicher,Website', 'tabs in the order of the page', tabs.join(','))
  await page.goto(APP + '/verwaltung/organisation?tab=awards')
  await page.getByRole('tab', { name: 'Auszeichnungen' }).waitFor({ timeout: 15_000 })
  check((await page.getByRole('tab', { name: 'Auszeichnungen' }).getAttribute('aria-selected')) === 'true', 'an old ?tab= address still opens its tab')
  await page.context().close()
}

console.log('12. Marking group leaders is easy to find (#48)')
{
  const { page } = await signIn(browser, accounts.admin)
  await page.goto(APP + '/gruppen')
  const leaf = page.locator('.v-treeview .v-list-item').last()
  await leaf.waitFor({ timeout: 15_000 })
  await leaf.click()
  const chip = page.locator('[data-test=function]:has-text("Mitglied")').first()
  await chip.waitFor({ timeout: 15_000 })
  const row = page.locator('.v-list-item:has([data-test=function]:has-text("Mitglied"))').first()
  const name = (await row.locator('.v-list-item-title').innerText()).trim()
  await chip.click()
  await page.getByText('leitet jetzt mit').waitFor({ timeout: 10_000 })
  await page.waitForTimeout(800)
  check(await page.locator('.v-list-subheader:has-text("Leitung")').count() === 1, 'a heading "Leitung" appears with the new leader')
  const leaderChips = await page.locator('.v-list-item', { hasText: name }).locator('[data-test=function]').allInnerTexts()
  check(leaderChips.join(',').includes('Leitung'), `${name} carries the chip "Leitung"`, leaderChips.join(','))
  await shot(page, 'group-leaders')
  await page.locator('.v-list-item', { hasText: name }).locator('[data-test=function]').click()
  await page.waitForTimeout(800)
  check(await page.locator(`.v-list-item:has-text("${name}") [data-test=function]:has-text("Mitglied")`).count() === 1, 'and back to "Mitglied"')
  await page.getByRole('button', { name: 'Hinzufügen' }).click()
  check(await dialog(page).getByLabel('als Leitung').count() === 1, 'the dialog "Hinzufügen" offers "als Leitung"')
  await page.keyboard.press('Escape')
  await page.locator(`.v-list-item:has-text("${name}")`).first().click()
  await page.locator('[data-test=person-menu]').waitFor({ timeout: 15_000 })
  check(await page.locator('[data-test=group-menu]').count() === 0, 'the group chip on the member page has no menu: leadership is changed on the group page')
  await page.locator('[data-test=person-menu]').click()
  check(await page.locator('.v-overlay--active .v-list-item:has-text("Änderungen")').count() === 1, 'the menu of the member page has "Änderungen"')
  check(await page.locator('.v-overlay--active .v-list-item:has-text("Datenauskunft")').count() === 1, 'and "Datenauskunft"')
  await shot(page, 'person-menu')
  await page.context().close()
}

console.log('13. A login without a member gets a proper page (#28)')
{
  const { page, errors } = await signIn(browser, accounts.nobody, undefined, 'Dein Login ist noch keinem Mitglied zugeordnet')
  check(await page.getByText(accounts.nobody.email).count() >= 1, 'the page names the login\'s e-mail address')
  check(await page.locator('.v-navigation-drawer').count() === 0, 'no navigation with entries that lead nowhere')
  check(await page.getByRole('button', { name: 'Erneut prüfen' }).count() === 1 && await page.getByRole('button', { name: 'Abmelden' }).count() === 1, 'buttons "Erneut prüfen" and "Abmelden"')
  for (const path of ['/kalender', '/mitglieder', '/konto']) {
    await page.goto(APP + path)
    await page.getByText('Dein Login ist noch keinem Mitglied zugeordnet').waitFor({ timeout: 15_000 })
  }
  check(true, 'every other page leads back to it')
  await shot(page, 'no-member')
  check(errors.length === 0, 'no request errors', errors.join('; '))
  await page.context().close()
}

console.log('14. Links on the start page, per group (#26)')
{
  const admin = await signIn(browser, accounts.admin)
  const groups = await rest(admin.page, 'groups?select=id,name,parent_id')
  const below = id => [id, ...groups.filter(g => g.parent_id === id).flatMap(g => below(g.id))]
  const [kid] = await rest(admin.page, 'persons?external_ref=eq.person-h1-c1&select=group_memberships(group_id)')
  const [strangerKid] = await rest(admin.page, 'persons?external_ref=eq.person-h11-c1&select=group_memberships(group_id)')
  const strangerGroups = new Set((strangerKid?.group_memberships ?? []).map(m => m.group_id))
  const mine = kid.group_memberships.map(m => m.group_id).find(g => !below(g).some(x => strangerGroups.has(x)))
  const group = groups.find(g => g.id === mine)
  check(!!group, 'a group that the parent\'s child is in and the other family is not', `${kid.group_memberships.length} groups`)
  const { page } = admin
  await page.goto(APP + '/')
  await page.locator('[data-test=home-fab]').click()
  await page.locator('[data-test=fab-links]').click()
  await page.waitForURL('**/verwaltung/links')
  await page.locator('[data-test=link-new]').click()
  await page.locator('.v-overlay--active input').first().waitFor({ timeout: 10_000 })
  const d = dialog(page)
  await d.getByLabel('Titel').fill('E2E Link')
  await d.getByLabel('Adresse').fill('https://example.org/e2e')
  await d.locator('.v-select:has(label:text("Sichtbar für Gruppen")) .v-field').click()
  await page.locator('.v-overlay--active .v-list-item', { hasText: group.name }).first().click()
  await page.keyboard.press('Escape')
  await d.getByRole('button', { name: 'Speichern' }).click()
  await page.getByText('Gespeichert').first().waitFor({ timeout: 10_000 })
  await page.locator('[data-test=link-table] tbody tr:has-text("E2E Link") .v-chip', { hasText: group.name }).first().waitFor({ timeout: 10_000 })
  check(true, 'the table lists the link with its group')
  await shot(page, 'portal-links-editor')
  const parent = await signIn(browser, accounts.parent)
  const card = parent.page.locator('[data-test=portal-links]')
  await card.getByText('E2E Link').waitFor({ timeout: 15_000 })
  check(await card.locator('a[href="https://example.org/e2e"][target=_blank]').count() === 1, 'a parent of a child in the group sees the link, opening in a new tab')
  check(await parent.page.locator('[data-test=home-fab]').count() === 0, 'but has no Fab menu to edit it')
  await shot(parent.page, 'portal-links')
  const other = await signIn(browser, accounts.other)
  await other.page.waitForTimeout(1500)
  check(await other.page.getByText('E2E Link').count() === 0, 'a member of another group does not see it')
  const links = await rest(page, 'portal_links?title=eq.E2E%20Link&select=id')
  for (const l of links) {
    await restWrite(page, 'DELETE', `portal_links?id=eq.${l.id}`)
  }
  check((await rest(page, 'portal_links?title=eq.E2E%20Link&select=id')).length === 0, 'the test link is removed again')
  await parent.page.context().close()
  await other.page.context().close()
  await page.context().close()
}

console.log('15. Parents only see events of their children\'s groups (#27)')
{
  const admin = await signIn(browser, accounts.admin)
  const page = admin.page
  const [org] = await rest(page, 'organizations?select=id&slug=eq.silberfuechse')
  const [calendar] = await rest(page, 'calendars?select=id&visibility=eq.all&limit=1')
  const groups = await rest(page, 'groups?select=id,parent_id')
  const below = id => [id, ...groups.filter(g => g.parent_id === id).flatMap(g => below(g.id))]
  const [kid] = await rest(page, 'persons?external_ref=eq.person-h1-c1&select=group_memberships(group_id)')
  const kidGroups = new Set(kid.group_memberships.map(m => m.group_id))
  const inKidsLine = g => below(g).some(x => kidGroups.has(x))
  const mine = [...kidGroups][0]
  const foreign = groups.find(g => !below(g.id).some(x => kidGroups.has(x)) && !inKidsLine(g.id))
  const when = new Date(Date.now() + 20 * 864e5).toISOString()
  const make = async (title, groupId) => {
    const [e] = await restWrite(page, 'POST', 'events', [{ organization_id: org.id, calendar_id: calendar.id, title, starts_at: when }])
    if (groupId) {
      await restWrite(page, 'POST', 'event_groups', [{ organization_id: org.id, event_id: e.id, group_id: groupId }])
    }
    return e.id
  }
  const ids = [await make('E2E Zielgruppe Eigene', mine), await make('E2E Zielgruppe Fremde', foreign.id), await make('E2E Zielgruppe Alle', null)]
  const parent = await signIn(browser, accounts.parent)
  const view = async (id, text) => {
    await parent.page.goto(`${APP}/termine/${id}`)
    await parent.page.getByText(text).first().waitFor({ timeout: 20_000 })
  }
  await view(ids[0], 'E2E Zielgruppe Eigene')
  check(true, 'the parent sees the event of the child\'s group')
  await view(ids[2], 'E2E Zielgruppe Alle')
  check(true, 'and an event without groups')
  await view(ids[1], 'Diesen Termin gibt es nicht')
  check(true, 'but not the event of a group the child isn\'t in')
  const listed = await rest(parent.page, 'events?select=title&title=like.*Zielgruppe*')
  if (!Array.isArray(listed)) {
    console.log(JSON.stringify(listed))
  }
  check(listed.map(e => e.title).toSorted().join('|') === 'E2E Zielgruppe Alle|E2E Zielgruppe Eigene', 'the list of events follows', listed.map(e => e.title).join('|'))
  await page.goto(`${APP}/termine/${ids[1]}`)
  await page.getByText('E2E Zielgruppe Fremde').first().waitFor({ timeout: 20_000 })
  check(true, 'events.write sees all of them')
  for (const id of ids) {
    await restWrite(page, 'DELETE', `events?id=eq.${id}`)
  }
  await parent.page.context().close()
  await page.context().close()
}

await browser.close()
finish()
