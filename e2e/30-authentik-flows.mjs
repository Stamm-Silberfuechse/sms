// Authentik's flows inside the app (#97): name, password and second factors in "Mein Konto" (confirmed with the password first),
// registration, password reset and invitation as public pages. Nothing stays changed: the name, the password and the second factors are
// put back. (Security keys are not part of it: the browser binds them to Authentik's address.)
import crypto from 'node:crypto'
import { chromium } from 'playwright'
import { accounts, APP, authentik, check, dialog, finish, shot, signIn } from './lib.mjs'

const browser = await chromium.launch()
const account = accounts.other
const { page, errors } = await signIn(browser, account)
const OLD_NAME = account.name

function totp (secret) {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'
  const bits = [...secret.replace(/=+$/, '')].map(c => alphabet.indexOf(c).toString(2).padStart(5, '0')).join('')
  const key = Buffer.from(bits.match(/.{8}/g).map(b => Number.parseInt(b, 2)))
  const counter = Buffer.alloc(8)
  counter.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30_000)))
  const h = crypto.createHmac('sha1', key).update(counter).digest()
  const o = h.at(-1) & 15
  return String((h.readUInt32BE(o) & 0x7F_FF_FF_FF) % 1_000_000).padStart(6, '0')
}
const userRow = async () => (await authentik('GET', `/core/users/?${new URLSearchParams({ search: account.email })}`)).results.find(u => u.email === account.email)
const deviceCount = async () => (await authentik('GET', `/authenticators/admin/all/?user=${(await userRow()).pk}`)).filter(d => d.confirmed !== false).length

async function openEntry (title, password = account.password) {
  await page.goto(`${APP}/konto`)
  await page.getByText(title, { exact: true }).first().click()
  const d = dialog(page)
  await d.getByText('Bitte bestätige dich').waitFor()
  await d.getByLabel('Passwort', { exact: true }).fill(password)
  await d.getByRole('button', { name: 'Bestätigen' }).click()
  return d
}

console.log('1. The page has the entries itself, the dialog asks for the password first')
{
  await page.goto(`${APP}/konto`)
  await page.getByText('Name und E-Mail-Adresse ändern').waitFor()
  // the only way to Authentik left on the page is linking a Google account (#42: that has to happen at Authentik)
  const leaving = await page.locator('a[href*="/if/flow/"], a[href*="auth."]').evaluateAll(as => as.map(a => a.getAttribute('href')).filter(h => !h.includes('/source/oauth/')))
  check(leaving.length === 0, 'no link leaves the app (except linking Google)', leaving.join(' '))
  await page.getByText('Name und E-Mail-Adresse ändern').click()
  const d = dialog(page)
  await d.getByText('Bitte bestätige dich').waitFor()
  await d.getByLabel('Passwort', { exact: true }).fill('falsch-falsch')
  check(await d.getByLabel('Passwort', { exact: true }).getAttribute('type') === 'password', 'the password is hidden at first')
  await d.locator('.mdi-eye-outline').click()
  check(await d.getByLabel('Passwort', { exact: true }).getAttribute('type') === 'text', 'the eye button shows it (Authentik: allow_show_password)')
  await d.locator('.mdi-eye-off-outline').click()
  await d.getByRole('button', { name: 'Bestätigen' }).click()
  await d.getByText(/Passwort/i).first().waitFor()
  await page.waitForTimeout(1500)
  check(await d.getByText('Bitte bestätige dich').count() === 1, 'a wrong password keeps the dialog on the confirmation')
  await shot(page, 'flows-confirm')
  await d.getByLabel('Passwort', { exact: true }).fill(account.password)
  await d.getByRole('button', { name: 'Bestätigen' }).click()
  await d.getByLabel('Name').waitFor({ timeout: 15_000 })
  check(await d.getByLabel('E-Mail-Adresse').inputValue() === account.email, 'after confirming, the form shows the current e-mail address')
  check(await d.getByLabel('Anmeldename').count() === 0, 'the internal user name is not asked for')
  await d.getByLabel('Name').fill('Olga Neuname')
  await shot(page, 'flows-profile')
  await d.getByRole('button', { name: 'Speichern' }).click()
  await d.getByText('Gespeichert').waitFor({ timeout: 15_000 })
  check((await userRow()).name === 'Olga Neuname', 'the name is changed at Authentik')
  await d.getByRole('button', { name: 'Schließen' }).click()
  await page.locator('.v-main').getByText('Olga Neuname').first().waitFor({ timeout: 15_000 })
  check(true, 'and shows on the page at once')
  const e = await userRow()
  check(e.username === account.email && e.email === account.email, 'the login (address) is unchanged')
  await authentik('PATCH', `/core/users/${e.pk}/`, { name: OLD_NAME })
}

console.log('2. Password change')
{
  const next = `${account.password}Neu1`
  let d = await openEntry('Passwort ändern')
  await d.getByLabel('Neues Passwort', { exact: true }).waitFor({ timeout: 15_000 })
  await d.getByLabel('Neues Passwort', { exact: true }).fill(next)
  await d.getByLabel('Neues Passwort wiederholen').fill(`${next}x`)
  await d.getByRole('button', { name: 'Passwort ändern' }).click()
  await d.locator('.v-alert, .v-messages__message').first().waitFor({ timeout: 15_000 })
  check(await d.getByText('Dein Passwort ist geändert').count() === 0, 'different repetitions are refused')
  await d.getByLabel('Neues Passwort', { exact: true }).fill(next)
  await d.getByLabel('Neues Passwort wiederholen').fill(next)
  await d.getByRole('button', { name: 'Passwort ändern' }).click()
  await d.getByText('Dein Passwort ist geändert').waitFor({ timeout: 15_000 })
  check(true, 'the password is changed')
  await d.getByRole('button', { name: 'Schließen' }).click()
  // the new password is the one asked for now; put the old one back
  d = await openEntry('Passwort ändern', next)
  await d.getByLabel('Neues Passwort', { exact: true }).waitFor({ timeout: 15_000 })
  check(true, 'the new password confirms')
  await d.getByLabel('Neues Passwort', { exact: true }).fill(account.password)
  await d.getByLabel('Neues Passwort wiederholen').fill(account.password)
  await d.getByRole('button', { name: 'Passwort ändern' }).click()
  await d.getByText('Dein Passwort ist geändert').waitFor({ timeout: 15_000 })
  await d.getByRole('button', { name: 'Schließen' }).click()
}

console.log('3. Second factors: authenticator app and recovery codes')
{
  check(await deviceCount() === 0, 'none to begin with')
  const d = await openEntry('Zweiter Faktor')
  await d.getByText('Noch kein zweiter Faktor').waitFor({ timeout: 15_000 })
  await d.getByRole('button', { name: 'Authenticator-App hinzufügen' }).click()
  await d.getByAltText('QR-Code zum Einrichten').waitFor({ timeout: 15_000 })
  const secret = (await d.locator('code').innerText()).trim()
  await shot(page, 'flows-totp')
  await d.getByLabel('Code').fill('000000')
  await d.getByRole('button', { name: 'Authenticator-App hinzufügen' }).last().click()
  await page.waitForTimeout(1500)
  check(await deviceCount() === 0, 'a wrong code adds nothing')
  await d.getByLabel('Code').fill(totp(secret))
  await d.getByRole('button', { name: 'Authenticator-App hinzufügen' }).last().click()
  await d.getByText('zuletzt benutzt', { exact: false }).or(d.getByText('noch nicht benutzt')).first().waitFor({ timeout: 15_000 })
  check(await deviceCount() === 1, 'the app is added')

  await d.getByRole('button', { name: 'Wiederherstellungscodes erzeugen' }).click()
  await d.getByText('Ich habe sie gespeichert').waitFor({ timeout: 15_000 })
  check(await d.locator('.user-select-all').count() >= 4, 'recovery codes are shown')
  await d.getByRole('button', { name: 'Ich habe sie gespeichert' }).click()
  await d.getByRole('button', { name: 'Wiederherstellungscodes erzeugen' }).waitFor({ timeout: 15_000 })
  check(await deviceCount() === 2, 'and stored')

  check(await d.getByRole('link', { name: 'Sicherheitsschlüssel bei Authentik einrichten' }).count() === 1, 'a security key is set up at Authentik (the browser binds it to that address)')
  await shot(page, 'flows-security')

  // sign-in now asks for the second factor in the app too: the dialog accepts a code
  await d.getByRole('button', { name: 'Schließen' }).click()
  const again = await openEntry('Zweiter Faktor')
  await again.getByLabel('Code aus der Authenticator-App').waitFor({ timeout: 15_000 }).catch(async error => {
    await shot(page, 'flows-mfa-failed')
    throw error
  })
  check(true, 'the second factor is asked for when confirming')
  await shot(page, 'flows-mfa')
  // a code counts once: wait for the next 30 s window after setting it up
  await page.waitForTimeout(30_500 - (Date.now() % 30_000))
  await again.getByLabel('Code aus der Authenticator-App').fill(totp(secret))
  await again.getByRole('button', { name: 'Bestätigen' }).click()
  await again.getByRole('button', { name: 'Authenticator-App hinzufügen' }).waitFor({ timeout: 20_000 })

  // remove everything again
  for (let n = 2; n > 0; n--) {
    await again.getByRole('button', { name: 'Entfernen' }).first().click()
    await dialog(page).getByRole('button', { name: 'Entfernen' }).last().click()
    await page.waitForTimeout(1200)
  }
  check(await deviceCount() === 0, 'all removed again')
  await again.getByRole('button', { name: 'Schließen' }).click()
}

console.log('4. Registration, password reset, invitation (public pages)')
{
  const context = await browser.newContext({ viewport: { width: 1000, height: 900 }, locale: 'de-DE' })
  const guest = await context.newPage()
  await guest.goto(`${APP}/anmelden`)
  await guest.getByRole('link', { name: 'Konto erstellen' }).waitFor({ timeout: 15_000 })
  check(await guest.getByRole('link', { name: 'Konto erstellen' }).count() === 1 && await guest.getByRole('link', { name: 'Passwort vergessen?' }).count() === 1, 'the sign-in page links both')

  await guest.getByRole('link', { name: 'Konto erstellen' }).click()
  await guest.getByLabel('E-Mail').waitFor({ timeout: 15_000 })
  check(await guest.getByLabel('Passwort', { exact: true }).count() === 1 && await guest.getByRole('button', { name: 'Konto erstellen' }).count() === 1, 'registration shows the form of the flow')
  check(await guest.getByText('Administration deine Registrierung').count() === 1, 'with its note')
  await shot(guest, 'flows-register')

  await guest.goto(`${APP}/passwort-vergessen`)
  await guest.getByLabel('E-Mail-Adresse').fill(account.email)
  await guest.getByRole('button', { name: 'Weiter' }).click()
  await guest.getByText('Wir haben dir eine E-Mail geschickt').waitFor({ timeout: 20_000 })
  check(true, 'password reset sends the mail')
  await shot(guest, 'flows-recover')

  await guest.goto(`${APP}/einladung/ungueltig-ungueltig`)
  await guest.getByText(/Einladung/).first().waitFor({ timeout: 15_000 })
  check(await guest.getByText('Ungültige Einladung').count() === 1, 'an unknown invitation says so')
  await context.close()
}

console.log('5. Accepting an invitation')
{
  const invited = accounts.invited
  const [flow] = (await authentik('GET', '/flows/instances/?slug=sms-dev-invitation')).results
  const invitation = await authentik('POST', '/stages/invitation/invitations/', {
    name: `sms-e2e-flows-${Date.now()}`, flow: flow.pk, single_use: true, fixed_data: { email: invited.email, name: 'Ida Eingeladen' },
  })
  const context = await browser.newContext({ viewport: { width: 1000, height: 900 }, locale: 'de-DE' })
  const guest = await context.newPage()
  await guest.goto(`${APP}/einladung/${invitation.pk}`)
  await guest.getByLabel('Passwort', { exact: true }).waitFor({ timeout: 15_000 })
  await shot(guest, 'flows-invitation')
  await guest.getByLabel('Passwort', { exact: true }).fill(invited.password)
  await guest.getByLabel(/wiederholen/).fill(invited.password)
  await guest.getByRole('button', { name: 'Konto anlegen' }).click()
  await guest.getByText('Dein Konto ist angelegt').waitFor({ timeout: 20_000 })
  const exists = (await authentik('GET', `/core/users/?${new URLSearchParams({ search: invited.email })}`)).results.some(u => u.email === invited.email)
  check(exists, 'the invited account exists')
  check(await guest.getByRole('button', { name: 'Anmelden' }).count() === 1, 'and the page leads to signing in')
  await context.close()
}

check(errors.length === 0, 'no request errors', errors.join(' / '))
await browser.close()
finish()
