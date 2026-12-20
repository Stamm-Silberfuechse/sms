// Files per member (#141): tags in the organization settings, upload / view / download / delete on the member page, only for roles with
// documents.read and documents.write, encrypted storage, every access in the activity log.
import { chromium } from 'playwright'
import { accounts, APP, check, dialog, finish, rest, shot, signIn } from './lib.mjs'

const browser = await chromium.launch()
const PDF = Buffer.from('%PDF-1.4\n1 0 obj\n<<>>\nendobj\ntrailer\n<<>>\n%%EOF\n')

console.log('1. The administration sets up the tags')
const admin = await signIn(browser, accounts.admin)
{
  const { page } = admin
  await page.goto(`${APP}/verwaltung/organisation?tab=tags`)
  await page.locator('[data-test=file-tags]').waitFor({ timeout: 15_000 })
  await page.locator('[data-test="tag-Foto-Einverständniserklärung"]').waitFor({ timeout: 15_000 })
  check(true, 'the photo consent tag is there from the start')
  check(await page.locator('[data-test="tag-Führungszeugnis"]').count() === 0, 'but none for police certificates (#229)')
  await page.locator('[data-test=tag-add]').click()
  await page.locator('[data-test=tag-name] input').fill('E2E Impfpass')
  await dialog(page).getByRole('button', { name: 'Speichern' }).click()
  await page.locator('[data-test="tag-E2E Impfpass"]').waitFor({ timeout: 10_000 })
  check(true, 'a tag is added')
  await shot(page, 'file-tags')
}

console.log('2. The Stammesführung uploads, views and deletes a file')
const { page, errors } = await signIn(browser, accounts.stafue)
const [kid] = await rest(page, 'persons?external_ref=eq.person-h1-c1&select=id,first_name,last_name,organization_id')
await page.goto(`${APP}/mitglieder/${kid.id}`)
const card = page.locator('[data-test=person-files]')
await card.waitFor({ timeout: 15_000 })
check((await card.innerText()).includes('Noch keine Dateien'), 'no files to begin with')
await page.locator('[data-test=file-upload]').click()
await dialog(page).locator('[data-test=file-input] input').setInputFiles({ name: 'einverstaendnis-scan.pdf', mimeType: 'application/pdf', buffer: PDF })
await dialog(page).locator('[data-test=file-tag]').click()
await page.locator('.v-overlay--active .v-list-item:has-text("Foto-Einverständniserklärung")').click()
check((await dialog(page).locator('[data-test=file-name] input').inputValue()) === 'einverstaendnis-scan', 'the name is suggested from the file')
await shot(page, 'file-upload')
await dialog(page).getByRole('button', { name: 'Hochladen' }).click()
await page.locator('[data-test="file-einverstaendnis-scan.pdf"]').waitFor({ timeout: 15_000 })
const row = await page.locator('[data-test="file-einverstaendnis-scan.pdf"]').innerText()
check(row.includes('Foto-Einverständniserklärung') && row.includes('PDF') === false, 'the file is listed with its tag', row.replaceAll('\n', ' '))
await shot(page, 'file-list')

const [{ id }] = await rest(page, 'person_files?select=id&name=eq.einverstaendnis-scan.pdf')
const bytes = await page.evaluate(async id => {
  const key = Object.keys(localStorage).find(k => k.startsWith('oidc.user:'))
  const token = JSON.parse(localStorage.getItem(key)).access_token
  const res = await fetch(`/api/documents/${id}`, { headers: { authorization: `Bearer ${token}` } })
  return { status: res.status, type: res.headers.get('content-type'), disposition: res.headers.get('content-disposition'), text: await res.text() }
}, id)
check(bytes.status === 200 && bytes.text.startsWith('%PDF-1.4') && bytes.type === 'application/pdf', 'the file comes back as it was', JSON.stringify({ ...bytes, text: bytes.text.slice(0, 12) }))
check(bytes.disposition?.startsWith('attachment'), 'as a download by default')
const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Herunterladen' }).first().click()])
check(download.suggestedFilename() === 'einverstaendnis-scan.pdf', 'the download button saves it under its name', download.suggestedFilename())

const logged = await admin.page.evaluate(async org => {
  const cfg = await (await fetch('/config.json')).json()
  const key = Object.keys(localStorage).find(k => k.startsWith('oidc.user:'))
  const token = JSON.parse(localStorage.getItem(key)).access_token
  const res = await fetch('/rest/v1/rpc/activity_entries', {
    method: 'POST',
    headers: { 'apikey': cfg.supabase.anonKey, 'authorization': `Bearer ${token}`, 'content-type': 'application/json' },
    body: JSON.stringify({ org, actions: ['document.upload', 'document.read'], lim: 10 }),
  })
  return res.json()
}, kid.organization_id)
check(logged.some(l => l.action === 'document.upload') && logged.some(l => l.action === 'document.read'), 'uploading and reading are in the activity log', JSON.stringify(logged))

const wrong = await page.evaluate(async id => {
  const key = Object.keys(localStorage).find(k => k.startsWith('oidc.user:'))
  const token = JSON.parse(localStorage.getItem(key)).access_token
  const res = await fetch(`/api/documents/persons/${id}?tag=00000000-0000-4000-8000-000000000000`, { method: 'POST', headers: { 'authorization': `Bearer ${token}`, 'content-type': 'application/pdf' }, body: '<script>1</script>' })
  return res.status
}, kid.id)
check(wrong === 415 || wrong === 400, 'something that is no PDF or image is refused', String(wrong))

await page.getByRole('button', { name: 'Löschen' }).last().click()
await dialog(page).getByRole('button', { name: 'Löschen' }).click()
await page.getByText('Datei gelöscht').waitFor({ timeout: 10_000 })
check((await rest(page, 'person_files?select=id')).length === 0, 'deleting removes it')

console.log('3. Others see nothing')
{
  const fr = await signIn(browser, accounts.fr)
  await fr.page.goto(`${APP}/mitglieder/${kid.id}`)
  await fr.page.getByText('Allgemein').first().waitFor({ timeout: 15_000 })
  check(await fr.page.locator('[data-test=person-files]').count() === 0, 'the Führungsrunde has no files card')
  const status = await fr.page.evaluate(async id => {
    const key = Object.keys(localStorage).find(k => k.startsWith('oidc.user:'))
    const token = JSON.parse(localStorage.getItem(key)).access_token
    return (await fetch(`/api/documents/${id}`, { headers: { authorization: `Bearer ${token}` } })).status
  }, id)
  check(status === 404 || status === 403, 'and the API gives them nothing', String(status))
  await fr.page.context().close()
}

console.log('4. Tags: rename and delete')
{
  const { page: p } = admin
  await p.goto(`${APP}/verwaltung/organisation?tab=tags`)
  await p.locator('[data-test="tag-E2E Impfpass"]').getByRole('button', { name: 'Löschen' }).click()
  await dialog(p).getByRole('button', { name: 'Löschen' }).click()
  await p.locator('[data-test="tag-E2E Impfpass"]').waitFor({ state: 'detached', timeout: 10_000 })
  check(true, 'an unused tag is deleted')
}

// the refused upload above answers 415 on purpose
const unexpected = errors.filter(e => !e.startsWith('415 POST'))
check(unexpected.length === 0, 'no request errors', unexpected.join('; '))
check(admin.errors.length === 0, 'no request errors (administration)', admin.errors.join('; '))
await browser.close()
finish()
