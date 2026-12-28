// Mail: Einstellungen ohne Server verschicken nicht stillschweigend nichts (#110). Saved settings without a server fall back to the
// server's .env settings, the page says so and shows a warning while mail only runs in test mode, the test-mode switch is off-limits
// without an own server, and the newsletter preview tells whether sending would really send. Leaves an `e2e-` server behind, which
// `accounts.py cleanup` removes.
import { chromium } from 'playwright'
import { accounts, apiCall, APP, check, finish, rest, shot, signIn } from './lib.mjs'

const browser = await chromium.launch()
const { page, errors } = await signIn(browser, accounts.admin)
const [org] = await rest(page, 'organizations?select=id&slug=eq.silberfuechse')
const settings = () => apiCall(page, 'GET', `/api/admin/mail-settings?org=${org.id}`)

await page.goto(`${APP}/verwaltung/organisation?tab=mail`)
await page.getByLabel('Server').waitFor({ timeout: 15_000 })
await page.getByLabel('Server').fill('')
await page.getByRole('button', { name: 'Speichern' }).click()
await page.getByText('Gespeichert', { exact: true }).first().waitFor({ timeout: 10_000 })

const saved = await settings()
check(saved.configured && saved.host === '', 'settings without a server are stored')
check(saved.delivery.own === false && saved.delivery.dry_run === saved.fallback.dry_run, 'they fall back to the server settings', JSON.stringify(saved.delivery))

await page.reload()
await page.getByLabel('Server').waitFor({ timeout: 15_000 })
await page.locator('[data-test=mail-fallback]').waitFor({ timeout: 10_000 })
check(await page.locator('[data-test=mail-fallback]').count() === 1, 'the page names the server settings')
check(await page.locator('[data-test=mail-dry-run]').count() === (saved.delivery.dry_run ? 1 : 0), 'test mode is shown exactly when mail only runs in test mode')
check(await page.locator('.v-switch:has-text("Testmodus") input').isDisabled(), 'the test-mode switch needs an own server')
await shot(page, '92-mail-fallback')

const [mail] = await rest(page, `mails?select=id&organization_id=eq.${org.id}&limit=1`)
if (mail) {
  const preview = await apiCall(page, 'GET', `/api/mails/${mail.id}/preview`)
  check(preview.dry_run === saved.delivery.dry_run, 'the newsletter preview tells whether sending would really send')
}

// leave a server that the cleanup removes
await page.getByLabel('Server').fill('e2e-smtp.example.invalid')
await page.getByRole('button', { name: 'Speichern' }).click()
await page.getByText('Gespeichert', { exact: true }).first().waitFor({ timeout: 10_000 })
const own = await settings()
check(own.delivery.own === true && own.delivery.dry_run === true, 'an own server keeps its test mode', JSON.stringify(own.delivery))
check(errors.length === 0, 'no request errors', errors.join(' / '))

await page.context().close()
await browser.close()
finish()
