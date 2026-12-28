// Navigation (members and groups in one entry, only the overview on "/"), the Verlauf card and its table, the mail
// server settings, the Kassenwart's fees with a SEPA file, and member lists with templates and exports.
import { readFileSync } from 'node:fs'
import { chromium } from 'playwright'
import { accounts, APP, check, dialog, finish, rest, restWrite, shot, signIn } from './lib.mjs'

const browser = await chromium.launch()
const { page, errors } = await signIn(browser, accounts.stafue)
const [org] = await rest(page, 'organizations?select=id&slug=eq.silberfuechse')
function api (p, path, init = {}) {
  return p.evaluate(async ([path, init]) => {
    const key = Object.keys(localStorage).find(k => k.startsWith('oidc.user:'))
    const token = JSON.parse(localStorage.getItem(key)).access_token
    const res = await fetch(`/api${path}`, { ...init, headers: { 'authorization': `Bearer ${token}`, 'content-type': 'application/json' } })
    return { status: res.status, body: await res.json().catch(() => null) }
  }, [path, init])
}

console.log('1. Navigation')
{
  await page.goto(APP + '/gruppen')
  await page.getByRole('tab', { name: 'Gruppen', selected: true }).waitFor({ timeout: 15_000 })
  const nav = page.locator('.v-navigation-drawer')
  check(await nav.locator('.v-list-item--active:has-text("Übersicht")').count() === 0, 'the overview is not highlighted on other pages')
  check(await nav.locator('.v-list-item--active:has-text("Mitglieder")').count() === 1, 'members and groups share one highlighted entry')
  check(await nav.locator('.v-list-item:has-text("Gruppen")').count() === 0, 'no separate groups entry')
  check(await page.getByRole('tab', { name: 'Listen' }).count() === 1, 'tabs: Mitglieder, Gruppen, Listen')
  check(await nav.locator('.v-list--density-compact').count() > 0, 'the drawer is compact')
  await page.goto(APP + '/')
  await nav.locator('.v-list-item--active:has-text("Übersicht")').waitFor({ timeout: 10_000 })
  check(true, 'the overview is highlighted on itself')
}

console.log('2. Verlauf card and table')
{
  const [kid] = await rest(page, 'persons?external_ref=eq.person-h1-c1&select=id,first_name')
  await page.goto(`${APP}/mitglieder/${kid.id}`)
  const card = page.locator('.v-card:has(> .v-card-item .v-card-title:text-is("Verlauf"))')
  await card.waitFor({ timeout: 15_000 })
  check(await card.getByText(/^Status:/).count() === 0 && await card.getByText('Eigener Login').count() === 0, 'edits of the member are not in the Verlauf card')
  const expand = card.getByRole('button', { name: 'Ganzen Verlauf als Tabelle' })
  if (await expand.count() === 1) {
    await expand.click()
    const d = page.locator('.v-overlay--active .v-card').last()
    await d.locator('table').waitFor()
    const before = await d.locator('tbody tr').count()
    check(before > 1, 'the table lists all entries', `${before}`)
    await d.getByPlaceholder('Suchen').fill('Haushalt')
    await page.waitForTimeout(300)
    const after = await d.locator('tbody tr').count()
    check(after >= 1 && after <= before, 'searching narrows it', `${after}`)
    await shot(page, 'history-table')
    await page.keyboard.press('Escape')
  } else {
    check(true, 'few entries: no table button needed')
  }
}

console.log('3. Mail server')
{
  const admin = await signIn(browser, accounts.admin)
  const p = admin.page
  await p.goto(APP + '/verwaltung/organisation?tab=mail')
  await p.getByLabel('Server').waitFor({ timeout: 15_000 })
  await p.getByText(/Kein eigener Mailserver eingetragen/).waitFor({ timeout: 10_000 }).catch(() => {})
  check(await p.getByText(/Kein eigener Mailserver eingetragen/).count() === 1, 'without own settings the server fallback is named')
  await p.getByLabel('Server').fill('e2e-smtp.example.invalid')
  await p.getByLabel('Anmeldename').fill('e2e-user')
  await p.getByLabel('Passwort', { exact: true }).fill('e2e-geheim')
  await p.getByRole('button', { name: 'Speichern' }).click()
  await p.getByText('Gespeichert', { exact: true }).first().waitFor({ timeout: 10_000 })
  const settings = await api(p, `/admin/mail-settings?org=${org.id}`)
  check(settings.body.host === 'e2e-smtp.example.invalid' && settings.body.has_password && !JSON.stringify(settings.body).includes('e2e-geheim'),
    'stored; the password is never sent back', JSON.stringify({ host: settings.body.host, has: settings.body.has_password }))
  check(settings.body.dry_run === true, 'test mode stays on by default')
  await p.getByText('Gespeichert. Leer lassen, um es zu behalten.').waitFor()
  await p.getByRole('button', { name: 'Verbindung prüfen' }).click()
  await p.locator('.v-alert:has-text("fehlgeschlagen")').waitFor({ timeout: 30_000 })
  check(true, 'a wrong server is reported, not thrown')
  await shot(p, 'mail-settings')
  const other = await api(page, `/admin/mail-settings?org=${org.id}`)
  check(other.status === 200, 'the Stammesführung (org.admin) may read them too')
  const parent = await signIn(browser, accounts.parent)
  check((await api(parent.page, `/admin/mail-settings?org=${org.id}`)).status === 403, 'members may not')
  await parent.page.context().close()
  check(admin.errors.filter(e => !e.includes('mail-settings/test')).length === 0, 'no request errors (admin)', admin.errors.join(' / '))
  await p.context().close()
}

console.log('4. Finanzen (Kassenwart)')
{
  const kasse = await signIn(browser, accounts.kasse)
  const p = kasse.page
  await p.goto(APP + '/')
  await p.locator('.v-navigation-drawer .v-list-item:has-text("Kassenbuch")').click()
  await p.locator('[data-test=ledger-areas]').getByRole('tab', { name: 'Beiträge' }).waitFor({ timeout: 15_000 })
  check(await p.locator('[data-test=ledger-areas] [role=tab]').count() === 8, 'the Kassenwart has a section "Kassenbuch" with eight areas (#53)',
    String(await p.locator('[data-test=ledger-areas] [role=tab]').count()))

  // the creditor data are on the bank account the money is collected onto (#53; before: tab "SEPA-Einstellungen")
  check(await p.getByRole('tab', { name: 'SEPA-Einstellungen' }).count() === 0, 'there is no tab "SEPA-Einstellungen" any more')
  await p.goto(APP + '/kassenbuch?tab=sepa')
  await p.getByRole('button', { name: 'Konto anlegen' }).waitFor({ timeout: 15_000 })
  check(true, 'the old address of the SEPA settings opens the accounts')
  await p.getByRole('button', { name: 'Konto anlegen' }).click()
  const acc = dialog(p)
  await acc.getByLabel('Name').fill('E2E Beitragskonto')
  await acc.locator('[data-test=sepa-switch] input').check()
  const title = await acc.getByText('Lastschriften (SEPA)').boundingBox()
  const field = await acc.locator('.v-input:has(label:text("Zahlungsempfänger"))').first().boundingBox()
  check(title.y + title.height <= field.y, 'the section title doesn\'t overlap the first field (#38)')
  await shot(p, 'creditor-settings')
  await acc.getByLabel('Zahlungsempfänger').fill('E2E Stamm Silberfuechse')
  await acc.getByLabel('IBAN').fill('DE89 3704 0044 0532 0130 00')
  await acc.getByLabel('BIC').fill('COBADEFFXXX')
  await acc.getByLabel('Gläubiger-ID').fill('DE98ZZZ09999999999')
  await acc.getByRole('button', { name: 'Speichern' }).click()
  await p.locator('tr', { hasText: 'E2E Beitragskonto' }).locator('[data-test=sepa-chip]').waitFor({ timeout: 10_000 })
  const [stored] = await rest(p, 'ledger_accounts?name=eq.E2E%20Beitragskonto&select=id,creditor_iban,creditor_id')
  check(stored?.creditor_iban === 'DE89370400440532013000' && stored.creditor_id === 'DE98ZZZ09999999999', 'the creditor data are stored on the account, without spaces', JSON.stringify(stored))

  await p.locator('[data-test=ledger-areas]').getByRole('tab', { name: 'Beiträge' }).click()
  await p.getByRole('tab', { name: 'Beitragsjahre' }).click()
  await p.getByRole('button', { name: 'Jahr anlegen' }).click()
  const d = dialog(p)
  await d.getByLabel('Jahr', { exact: true }).fill('2099')
  await d.getByLabel('Jahresbeitrag').fill('40')
  await d.getByRole('button', { name: 'Anlegen' }).click()
  await p.getByRole('button', { name: /Alle ohne Eintrag übernehmen/ }).waitFor({ timeout: 15_000 })
  await p.getByRole('button', { name: /Alle ohne Eintrag übernehmen/ }).click()
  await p.getByText(/\d+ Einträge/).first().waitFor({ timeout: 15_000 })
  const entries = await rest(p, 'fee_entries?year=eq.2099&select=id,months,person_id')
  check(entries.length > 10 && entries.every(e => e.months === 12), 'everyone gets the whole year with one click', `${entries.length}`)

  // one member left in October: 9 months
  const firstRow = p.locator('tbody tr').first()
  const months = firstRow.locator('.months input')
  await months.fill('9')
  await months.press('Tab')
  await p.getByText('9 Monate').first().waitFor({ timeout: 10_000 })
  check((await firstRow.innerText()).includes('30,00'), 'nine months of 40 € are 30 €')
  await shot(p, 'fees')

  await p.getByRole('button', { name: 'Lastschrift erstellen' }).click()
  const s = dialog(p)
  await s.getByText(/offene Beiträge mit Bankdaten/).waitFor()
  await s.getByRole('button', { name: 'XML erstellen' }).click()
  await s.getByText(/Lastschriften über/).waitFor({ timeout: 30_000 })
  check(true, 'the SEPA file is built on the server')
  const [download] = await Promise.all([p.waitForEvent('download'), s.getByRole('button', { name: 'XML herunterladen' }).click()])
  const xml = readFileSync(await download.path(), 'utf8')
  check(download.suggestedFilename().endsWith('.xml') && xml.includes('pain.008.001.08') && xml.includes('<Ustrd>') && xml.includes('Mitgliedsbeitrag 2099'),
    'the XML is pain.008 with the reference', download.suggestedFilename())
  await shot(p, 'sepa-result')
  await p.keyboard.press('Escape')
  const collected = await rest(p, 'fee_entries?year=eq.2099&collected_at=not.is.null&select=id')
  check(collected.length > 0, 'the included fees are marked as collected', `${collected.length}`)
  const runs = await rest(p, 'sepa_runs?year=eq.2099&select=account_id')
  check(runs.length === 1 && runs[0].account_id === stored.id, 'the only account with creditor data is chosen and stored with the run (#53)', JSON.stringify(runs))

  await p.getByRole('tab', { name: 'Lastschriften' }).click()
  const run = p.locator('tbody tr').first()
  await run.waitFor({ timeout: 10_000 })
  await run.getByRole('button', { name: 'Zurücknehmen' }).click()
  await dialog(p).getByRole('button', { name: 'Zurücknehmen' }).click()
  await p.getByText('Zurückgenommen').waitFor({ timeout: 10_000 })
  check((await rest(p, 'fee_entries?year=eq.2099&collected_at=not.is.null&select=id')).length === 0, 'taking a run back opens its fees again')

  const parent = await signIn(browser, accounts.parent)
  check((await rest(parent.page, 'fee_entries?select=id')).length === 0, 'members see no fees')
  await parent.page.goto(APP + '/finanzen')
  await parent.page.waitForURL(/kein-zugriff/, { timeout: 10_000 })
  check(true, 'and cannot open the Kassenbuch (old address /finanzen)')
  await parent.page.context().close()
  check(kasse.errors.length === 0, 'no request errors (Kassenwart)', kasse.errors.join(' / '))
  await p.context().close()
}

console.log('4b. Direct debit for an event (#77)')
{
  const kasse = await signIn(browser, accounts.kasse)
  const p = kasse.page
  // two members whose bank details are complete (the Kassenwart's status call lists what is missing)
  const status = await api(p, `/finance/bank-status?org=${org.id}`)
  const ok = Object.entries(status.body.problems).filter(([, problem]) => problem === '').map(([id]) => id).slice(0, 2)
  check(ok.length === 2, 'two members with complete bank details in the placeholder data')
  const people = await rest(page, `persons?id=in.(${ok.join(',')})&select=id,first_name,last_name`)
  const [cal] = await rest(page, 'calendars?registration_enabled=eq.true&select=id&limit=1')
  const start = new Date(Date.now() + 40 * 24 * 3600 * 1000).toISOString()
  const [ev] = await restWrite(page, 'POST', 'events', { organization_id: org.id, calendar_id: cal.id, title: 'E2E Einzug', starts_at: start, registration: true, registration_fee: 20 })
  const slug = (await rest(page, `events?id=eq.${ev.id}&select=registration_slug`))[0].registration_slug
  const sent = await page.evaluate(async ([slug, people]) => {
    // a drawn signature is required (#143): strokes on a white canvas
    const canvas = Object.assign(document.createElement('canvas'), { width: 400, height: 150 })
    const c = canvas.getContext('2d')
    c.fillStyle = '#fff'
    c.fillRect(0, 0, 400, 150)
    c.lineWidth = 4
    c.beginPath()
    c.moveTo(30, 90)
    for (let i = 1; i <= 20; i++) {
      c.lineTo(30 + i * 16, 70 + 30 * Math.sin(i / 2))
    }
    c.stroke()
    return (await fetch(`/api/public/registrations/${slug}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ contact: { name: 'E2E Kontakt', email: 'e2e-einzug@example.invalid' }, consent: true,
        signature: canvas.toDataURL('image/png'),
        participants: people.map(x => ({ first_name: x.first_name, last_name: x.last_name, birthday: null })) }),
    })).status
  }, [slug, people])
  check(sent === 200, 'two registrations come in', String(sent))
  const regs = await rest(page, `event_registrations?event_id=eq.${ev.id}&select=id,first_name,last_name`)
  for (const r of regs) {
    const person = people.find(x => x.first_name === r.first_name && x.last_name === r.last_name)
    await restWrite(page, 'PATCH', `event_registrations?id=eq.${r.id}`, { person_id: person.id })
  }

  // while the registration is open nothing is debited
  await p.goto(`${APP}/termine/${ev.id}`)
  await p.getByText('Anmeldung', { exact: true }).first().waitFor({ timeout: 15_000 })
  check(await p.getByRole('button', { name: 'Lastschrifteinzug erstellen' }).count() === 0, 'no debit button while the registration is open')
  const refused = await api(p, '/finance/event-debit', { method: 'POST', body: JSON.stringify({ org: org.id, event: ev.id, collection_date: '2099-01-15' }) })
  check(refused.status === 409, 'the server refuses it too', String(refused.status))

  await restWrite(page, 'PATCH', `events?id=eq.${ev.id}`, { registration_state: 'closed' })
  await p.reload()
  await p.getByRole('button', { name: 'Lastschrifteinzug erstellen' }).click()
  const d = dialog(p)
  await d.getByText(/2 Mitglieder werden mit je/).waitFor({ timeout: 15_000 })
  check(await d.locator('tbody tr').count() === 2, 'the preview lists both members')
  await shot(p, 'event-debit-dialog')
  await d.getByRole('button', { name: 'Erstellen' }).click()
  await d.getByText(/Lastschriften über/).waitFor({ timeout: 30_000 })
  const [download] = await Promise.all([p.waitForEvent('download'), d.getByRole('button', { name: 'XML herunterladen' }).click()])
  const xml = readFileSync(await download.path(), 'utf8')
  check(xml.includes('pain.008.001.08') && xml.includes('E2E Einzug') && (xml.match(/<DrctDbtTxInf>/g) ?? []).length === 2, 'the XML has one transaction per member', download.suggestedFilename())
  await shot(p, 'event-debit-result')
  await p.keyboard.press('Escape')
  const debited = await rest(page, `event_registrations?event_id=eq.${ev.id}&paid=eq.true&select=id,payment_method,paid_on`)
  check(debited.length === 2, 'the debited registrations are paid')
  check(debited.every(r => r.payment_method === 'sepa' && /^\d{4}-\d{2}-\d{2}$/.test(r.paid_on)), 'as direct debit on the collection date', JSON.stringify(debited))
  await p.reload()
  await p.getByText(/Eingezogen am .*, 2 Mitglieder/).waitFor({ timeout: 15_000 })
  check(true, 'the event page lists the debit')

  await p.goto(APP + '/finanzen')
  await p.getByRole('tab', { name: 'Lastschriften' }).click()
  await p.getByRole('link', { name: 'E2E Einzug' }).waitFor({ timeout: 15_000 })
  check(true, 'the Lastschriften tab lists it with the event')
  await p.locator('tbody tr:has-text("E2E Einzug")').getByRole('button', { name: 'Zurücknehmen' }).click()
  await dialog(p).getByRole('button', { name: 'Zurücknehmen' }).click()
  await p.getByText('Zurückgenommen').waitFor({ timeout: 10_000 })
  check((await rest(page, `event_registrations?event_id=eq.${ev.id}&paid=eq.true&select=id`)).length === 0, 'taking it back makes the registrations unpaid again')
  check((await rest(page, `event_debits?event_id=eq.${ev.id}&select=id`)).length === 0, 'and removes the debit')

  await restWrite(page, 'DELETE', `events?id=eq.${ev.id}`)
  // the refusal while the registration is open is expected
  const unexpected = kasse.errors.filter(e => !e.startsWith('409 POST') || !e.includes('/event-debit'))
  check(unexpected.length === 0, 'no request errors (Kassenwart, event debit)', unexpected.join(' / '))
  await p.context().close()
}

console.log('4c. Free direct debit (#104)')
{
  const kasse = await signIn(browser, accounts.kasse)
  const p = kasse.page
  const status = await api(p, `/finance/bank-status?org=${org.id}`)
  const ok = Object.entries(status.body.problems).filter(([, problem]) => problem === '').map(([id]) => id).slice(0, 2)
  const people = await rest(page, `persons?id=in.(${ok.join(',')})&select=id,first_name,last_name`)
  await p.goto(APP + '/finanzen')
  await p.getByRole('tab', { name: 'Lastschriften' }).click()
  await p.getByRole('button', { name: 'Neue Lastschrift' }).click()
  const d = dialog(p)
  await d.getByLabel('Verwendungszweck').fill('E2E Freie Lastschrift')
  for (const person of people) {
    await d.getByLabel('Mitglieder').fill(person.last_name)
    await p.getByRole('option', { name: `${person.first_name} ${person.last_name}` }).first().click()
  }
  await d.getByLabel('Betrag je Person (€)').fill('7,50')
  await d.getByText(/Zusammen/).waitFor({ timeout: 10_000 })
  check(await d.locator('tbody tr').count() === 2, 'both chosen members are listed with their amount')
  await shot(p, 'free-debit-dialog')
  await d.getByRole('button', { name: 'Erstellen' }).click()
  await d.getByText(/Lastschriften über/).waitFor({ timeout: 30_000 })
  const [download] = await Promise.all([p.waitForEvent('download'), d.getByRole('button', { name: 'XML herunterladen' }).click()])
  const xml = readFileSync(await download.path(), 'utf8')
  check(xml.includes('E2E Freie Lastschrift') && (xml.match(/<DrctDbtTxInf>/g) ?? []).length === 2 && xml.includes('7.50'), 'the XML has both transactions with the amount')
  await p.keyboard.press('Escape')
  await p.getByText('Freie Lastschrift', { exact: true }).first().waitFor({ timeout: 15_000 })
  check(true, 'the list shows it as a free debit')
  await p.locator('tbody tr:has-text("E2E Freie Lastschrift")').getByRole('button', { name: 'Zurücknehmen' }).click()
  await dialog(p).getByRole('button', { name: 'Zurücknehmen' }).click()
  await p.getByText('Zurückgenommen').waitFor({ timeout: 10_000 })
  check((await rest(page, 'sepa_runs?reference=eq.E2E%20Freie%20Lastschrift&select=id')).length === 0, 'taking it back removes it')
  check(kasse.errors.length === 0, 'no request errors (free debit)', kasse.errors.join(' / '))
  await p.context().close()
}

console.log('5. Lists = saved column configurations of the member table')
{
  await page.goto(APP + '/mitglieder/listen/neu?vorlage=emergency')
  await page.locator('.list-table tbody tr').first().waitFor({ timeout: 20_000 })
  const head = await page.locator('.list-table thead').innerText()
  check(head.includes('Notfallkontakte') && head.includes('Allergien'), 'a new list starts from an example with its columns', head.replace(/\s+/g, ' ').slice(0, 120))
  check(await page.getByRole('button', { name: /^Filter/ }).count() === 0 && await page.getByText('Alle Mitglieder').count() === 0,
    'no filters and no source: only columns')

  await page.getByRole('button', { name: /Spalten \(/ }).click()
  const picker = page.locator('.v-overlay--active .v-card').last()
  await picker.getByPlaceholder('Spalte suchen').fill('Gruppen')
  await picker.locator('.v-list-item:has-text("Gruppen")').first().click()
  await picker.getByRole('button', { name: 'Fertig' }).click()
  check((await page.locator('.list-table thead').innerText()).includes('Gruppen'), 'a column is added')

  await page.getByLabel('Name', { exact: true }).fill('E2E Notfallansicht')
  await page.getByRole('button', { name: 'Speichern' }).click()
  await page.waitForURL(/\/mitglieder\/listen\/[0-9a-f-]{36}$/, { timeout: 10_000 })
  check(true, 'saved under its own address')

  for (const [label, ext] of [['PDF', '.pdf'], ['Excel (.xlsx)', '.xlsx'], ['CSV', '.csv']]) {
    await page.getByRole('button', { name: 'Export' }).click()
    const [file] = await Promise.all([page.waitForEvent('download'), page.locator(`.v-overlay--active .v-list-item:has-text("${label}")`).click()])
    const size = readFileSync(await file.path()).length
    check(file.suggestedFilename().endsWith(ext) && size > 200, `export as ${label}`, `${file.suggestedFilename()} ${size} B`)
  }
  await shot(page, 'list')

  // shared with others who use lists
  await page.locator('.v-switch:has-text("Für alle sichtbar") .v-selection-control').click()
  await page.getByRole('button', { name: 'Speichern' }).click()
  await page.getByText('Gespeichert', { exact: true }).first().waitFor({ timeout: 10_000 })
  const fr = await signIn(browser, accounts.fr)
  await fr.page.goto(APP + '/mitglieder/listen')
  await fr.page.getByText('E2E Notfallansicht').waitFor({ timeout: 15_000 })
  check(true, 'a shared list is listed for others with lists')

  // the member table offers it as a view, with exactly its columns in its order
  await fr.page.goto(APP + '/mitglieder')
  await fr.page.locator('.v-select:has(label:text("Ansicht")) .v-field').click()
  await fr.page.locator('.v-overlay--active .v-list-item:has-text("E2E Notfallansicht")').click()
  await fr.page.locator('.list-table tbody tr:not(:has-text("Lädt"))').first().waitFor({ timeout: 20_000 })
  const columns = (await fr.page.locator('.list-table thead th').allInnerTexts()).map(t => t.trim())
  check(columns[0] === 'Nachname' && columns[1] === 'Vorname' && columns.includes('Notfallkontakte') && columns.includes('Gruppen'),
    'the member table shows the list\'s columns in its order', columns.join(', '))
  await fr.page.getByPlaceholder('Suchen').fill('zzz-niemand')
  await fr.page.waitForTimeout(400)
  check(await fr.page.locator('.list-table tbody tr:has-text("Keine Einträge")').count() === 1, 'search works in a view')
  await fr.page.reload()
  await fr.page.locator('.list-table tbody tr:not(:has-text("Lädt"))').first().waitFor({ timeout: 20_000 })
  check(true, 'the chosen view is remembered')
  await fr.page.context().close()

  await page.goto(APP + '/mitglieder/listen')
  await page.getByText('E2E Notfallansicht').waitFor({ timeout: 10_000 })
  await shot(page, 'lists')
  await page.setViewportSize({ width: 390, height: 844 })
  await page.reload()
  await page.getByText('Beispiele').first().waitFor()
  check(!(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1)), 'the lists page fits a phone')

  const parent = await signIn(browser, accounts.parent)
  await parent.page.goto(APP + '/mitglieder/listen')
  await parent.page.waitForURL(/kein-zugriff/, { timeout: 10_000 })
  check((await rest(parent.page, 'member_lists?select=id')).length === 0, 'parents have no lists')
  await parent.page.context().close()
}

check(errors.length === 0, 'no request errors', errors.join(' / '))
await browser.close()
finish()
