// Fahrtenbericht: written in the editor on a past event, shown on the event page, on the public gallery page
// when marked public, sanitized; parents can't write it; a leader of the event's group can.
import { chromium } from 'playwright'
import { accounts, APP, check, dialog, finish, rest, restWrite, shot, signIn } from './lib.mjs'

const browser = await chromium.launch()
const { page, errors } = await signIn(browser, accounts.stafue)
const [org] = await rest(page, 'organizations?select=id&slug=eq.silberfuechse')
const [event] = await restWrite(page, 'POST', 'events', {
  organization_id: org.id, title: 'E2E Bericht', starts_at: new Date(Date.now() - 2 * 864e5).toISOString(),
})
const [gallery] = await restWrite(page, 'POST', 'galleries', { organization_id: org.id, event_id: event.id, title: 'E2E Bericht', published: true })
const [{ public_slug: slug }] = await rest(page, `galleries?id=eq.${gallery.id}&select=public_slug`)
const publicReport = () => page.evaluate(async s => (await (await fetch(`/api/public/galleries/${s}`, { cache: 'no-store' })).json()).report, slug)

console.log('1. Write the report')
await page.goto(`${APP}/termine/${event.id}`)
await page.getByRole('button', { name: 'Fahrtenbericht schreiben' }).waitFor({ timeout: 15_000 })
check(await page.locator('.v-card-title:text-is("Fahrtenbericht")').count() === 0, 'without a report there is no empty card, only the button')
await shot(page, 'report-empty')
await page.getByRole('button', { name: 'Fahrtenbericht schreiben' }).click()
const d = dialog(page)
await d.locator('.ProseMirror').click()
await page.keyboard.type('Wir waren drei Tage im Wald. <script>alert(1)</script>')
await d.getByLabel('Anderen Namen angeben').check({ force: true })
await d.getByLabel('Geschrieben von (Name)').fill('Anna B.')
await d.getByLabel('Auf der öffentlichen Fotoseite zeigen').check({ force: true })
await d.getByRole('button', { name: 'Speichern' }).click()
await page.getByText('Bericht gespeichert').first().waitFor({ timeout: 10_000 })
await page.getByText('Wir waren drei Tage im Wald.').first().waitFor({ timeout: 10_000 })
check(await page.getByText('von Anna B.').count() > 0, 'the event page shows the report with its author')
check(await page.locator('.report script').count() === 0 && await page.locator('.report').innerText().then(t => t.includes('<script>')), 'a typed <script> stays text and never becomes a tag')
await page.waitForTimeout(500)
await shot(page, 'report-event')

console.log('2. Public page')
const report = await publicReport()
check(report?.html.includes('Wir waren drei Tage im Wald.') && !report.html.includes('<script') && report.author === 'Anna B.', 'the public gallery shows the report, sanitized')
await restWrite(page, 'PATCH', `events?id=eq.${event.id}`, { report_public: false })
check(await publicReport() === null, 'not public when the writer says so')

console.log('3. Who may write')
{
  const { page: parent } = await signIn(browser, accounts.parent)
  await parent.goto(`${APP}/termine/${event.id}`)
  await parent.getByText('Wir waren drei Tage im Wald.').first().waitFor({ timeout: 15_000 })
  check(await parent.getByRole('button', { name: 'Bericht bearbeiten' }).count() === 0, 'a parent reads the report but cannot edit it')
  const res = await restWrite(parent, 'POST', 'rpc/save_event_report', { event: event.id, html: '<p>x</p>', author_person: null, author_name: 'x', is_public: false })
    .then(() => 'saved', String)
  check(res.includes('42501') || res.includes('403'), 'and the database refuses', res.slice(0, 80))
  await parent.context().close()
}
check(errors.length === 0, 'no request errors', errors.join('; '))

await browser.close()
finish()
