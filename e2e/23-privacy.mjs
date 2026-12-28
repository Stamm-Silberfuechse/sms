// Data protection: health data encrypted in the database and readable only through sms-api, reads logged without
// values, the data export (Art. 15) for a member and for one's own account, Verwaltung → Datenschutz, privacy links,
// map tiles through the server, security headers.
import { chromium } from 'playwright'
import { accounts, apiCall, APP, check, finish, rest, restWrite, shot, signIn } from './lib.mjs'

const browser = await chromium.launch()
const { page: admin, errors } = await signIn(browser, accounts.admin)
const [org] = await rest(admin, 'organizations?select=id,settings&slug=eq.silberfuechse')
const privacyBefore = org.settings?.privacy ?? null

console.log('1. Verwaltung → Datenschutz')
{
  await admin.goto(APP + '/verwaltung')
  await admin.getByText('Datenschutz', { exact: true }).first().click()
  await admin.getByText('Fällig zum Löschen').waitFor({ timeout: 15_000 })
  await admin.getByText(/vorhanden \(Kennung/).waitFor({ timeout: 10_000 })
  check(await admin.locator('.v-chip:has-text("aktiv")').count() === 1, 'encryption is active (key there, nothing in clear text, enforced)')
  const clear = await admin.locator('tr:has-text("Unverschlüsselt") td').innerText()
  check(clear.trim() === '0', 'nothing stored in clear text', clear)
  await admin.getByLabel('Datenschutzhinweise (Adresse)').fill('https://e2e.invalid/datenschutz')
  await admin.getByLabel('Impressum (Adresse)').fill('https://e2e.invalid/impressum')
  await admin.getByLabel('Ansprechperson Datenschutz (Name, E-Mail)').fill('E2E Datenschutz, datenschutz@e2e.invalid')
  await admin.locator('.v-card:has-text("Datenschutzhinweise und Impressum") button[type=submit]').click()
  await admin.getByText('Gespeichert', { exact: true }).waitFor({ timeout: 10_000 })
  const [saved] = await rest(admin, `organizations?select=settings&id=eq.${org.id}`)
  check(saved.settings.privacy?.policy_url === 'https://e2e.invalid/datenschutz' && saved.settings.privacy?.bank_months === 14,
    'links stored, retention defaults kept', JSON.stringify(saved.settings.privacy))
  const p = saved.settings.privacy ?? {}
  check(p.auto === true && p.person_months === 36 && p.finance_years === 10 && p.contact_months === 12 && p.signature_months === 36,
    'automatic deletion is on by default, with periods for former members, contacts, signatures and finance data (#10)')
  for (const label of ['Ehemalige Mitglieder (Monate)', 'Kontaktdaten in Anmeldungen (Monate)', 'Unterschriften (Monate)', 'Finanzdaten (Jahre)']) {
    check(await admin.getByLabel(label).count() === 1, `the period "${label}" can be set`)
  }
  await shot(admin, 'privacy-admin')
}

console.log('2. Health data: encrypted at rest, clear on the page, the read logged')
let kid
let healthBefore
{
  const { page: parent, errors: parentErrors } = await signIn(browser, accounts.parent)
  ;[kid] = await rest(parent, 'persons?external_ref=eq.person-h1-c1&select=id,first_name,last_name')
  const read = await apiCall(parent, 'POST', '/api/sensitive/persons', { org: org.id, ids: [kid.id], sections: ['health'], purpose: 'e2e' })
  healthBefore = read.persons[kid.id]?.health ?? null
  await apiCall(parent, 'PUT', `/api/sensitive/persons/${kid.id}/health`, { data: { ...healthBefore, allergies: 'E2E Pollen' } })
  const [row] = await rest(parent, `person_details?person_id=eq.${kid.id}&section=eq.health&select=data`)
  check(Object.values(row.data).every(v => /^enc:v2:[0-9a-f]{8}:/.test(v)) && !JSON.stringify(row).includes('Pollen'),
    'the database (and every backup of it) holds only ciphertext')
  let refused = false
  try {
    await restWrite(parent, 'PATCH', `person_details?person_id=eq.${kid.id}&section=eq.health`, { data: { allergies: 'Klartext' } })
  } catch {
    refused = true
  }
  check(refused, 'writing clear text directly into the database is refused')
  // that refusal is the one expected request error
  parentErrors.splice(0, parentErrors.length, ...parentErrors.filter(e => !e.includes('PATCH') || !e.includes('person_details')))

  await parent.goto(`${APP}/mitglieder/${kid.id}`)
  await parent.getByText('E2E Pollen').waitFor({ timeout: 15_000 })
  check(true, 'the family sees the allergies in clear text on the member page')
  await shot(parent, 'privacy-member')

  // Art. 15: the member's data as a file
  await parent.locator('[data-test=person-menu]').click()
  const [file] = await Promise.all([parent.waitForEvent('download'), parent.locator('.v-overlay--active .v-list-item', { hasText: 'Datenauskunft' }).click()])
  const doc = JSON.parse(await (await import('node:fs/promises')).readFile(await file.path(), 'utf8'))
  check(doc.format === 'sms-datenauskunft/1' && doc.person.id === kid.id && doc.details.health?.allergies === 'E2E Pollen',
    'Datenauskunft: the member\'s data, health data decrypted', file.suggestedFilename())
  check(!JSON.stringify(doc).includes('enc:v'), 'no ciphertext in the export')

  await parent.goto(`${APP}/konto`)
  await parent.getByText('Fragen zum Datenschutz').waitFor({ timeout: 15_000 })
  check(await parent.getByText('datenschutz@e2e.invalid', { exact: false }).count() === 1
    && await parent.locator('a[href="https://e2e.invalid/datenschutz"]').count() === 1, 'Mein Konto names the contact and links the privacy notice')
  const [own] = await Promise.all([parent.waitForEvent('download'), parent.getByRole('button', { name: 'Meine Daten herunterladen' }).click()])
  const mine = JSON.parse(await (await import('node:fs/promises')).readFile(await own.path(), 'utf8'))
  check(mine.account?.email?.startsWith('sms-e2e-') && mine.persons.some(p => p.person.id === kid.id && p.details.health?.allergies === 'E2E Pollen'),
    'Meine Daten: the login and the family, decrypted')
  await shot(parent, 'privacy-account')
  check(parentErrors.length === 0, 'no request errors (parent)', parentErrors.join('; '))
  await parent.context().close()
}

console.log('3. Logs: who read and changed it, never the value')
{
  await admin.goto(APP + '/verwaltung/protokoll')
  await admin.locator('.v-chip:has-text("Datenschutz")').first().click()
  await admin.getByText('vertrauliche Daten angesehen').first().waitFor({ timeout: 15_000 })
  check(await admin.getByText(`Gesundheitsdaten: ${kid.first_name} ${kid.last_name}`).count() > 0, 'reading the child\'s health data is logged')
  await shot(admin, 'privacy-log')
  const log = await rest(admin, 'rpc/activity_entries?' + new URLSearchParams({ org: org.id, q: 'Pollen', lim: '5' }))
  check(Array.isArray(log) && log.length === 0, 'the value itself is in no log entry')
  const history = await rest(admin, 'rpc/audit_entries?' + new URLSearchParams({ subject_type: 'person', subject_id: kid.id }))
  const change = history.find(e => e.source === 'person_details' && e.changes['data.allergies'])
  check(change?.changes['data.allergies']?.sealed === true && !JSON.stringify(history).includes('Pollen'), 'the change history records the change without the value')
}

console.log('4. Maps without OpenStreetMap seeing visitors, security headers')
{
  const [event] = await restWrite(admin, 'POST', 'events', {
    organization_id: org.id, title: 'E2E Karte', starts_at: new Date(Date.now() + 86_400_000).toISOString(),
    location: 'E2E Ort', location_lat: 49.452, location_lon: 11.077,
  })
  {
    const external = []
    const tiles = []
    admin.on('request', r => {
      if (r.url().includes('tile.openstreetmap.org')) {
        external.push(r.url())
      }
      if (r.url().includes('/api/public/tiles/')) {
        tiles.push(r.url())
      }
    })
    await admin.goto(`${APP}/termine/${event.id}`)
    await admin.locator('.leaflet-tile-loaded').first().waitFor({ timeout: 20_000 })
    check(tiles.length > 0 && external.length === 0, 'map tiles come from the own server', `${tiles.length} own, ${external.length} external`)
    await restWrite(admin, 'DELETE', `events?id=eq.${event.id}`)
  }
  const res = await fetch(APP + '/')
  check((res.headers.get('strict-transport-security') ?? '').includes('max-age=') && res.headers.get('x-content-type-options') === 'nosniff'
    && !!res.headers.get('referrer-policy'), 'HSTS and security headers are sent')
}

// leave things as they were
{
  const { page: parent } = await signIn(browser, accounts.parent)
  await (healthBefore
    ? apiCall(parent, 'PUT', `/api/sensitive/persons/${kid.id}/health`, { data: healthBefore })
    : restWrite(parent, 'DELETE', `person_details?person_id=eq.${kid.id}&section=eq.health`))
  await parent.context().close()
  const [current] = await rest(admin, `organizations?select=settings&id=eq.${org.id}`)
  const settings = { ...current.settings }
  if (privacyBefore) {
    settings.privacy = privacyBefore
  } else {
    delete settings.privacy
  }
  await restWrite(admin, 'PATCH', `organizations?id=eq.${org.id}`, { settings })
}

check(errors.length === 0, 'no request errors (admin)', errors.join('; '))
await browser.close()
finish()
