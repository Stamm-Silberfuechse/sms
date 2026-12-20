// Content Security Policy (report only for now) and sign-out revoking the refresh token (#237).
import { chromium } from 'playwright'
import { accounts, APP, check, finish, signIn } from './lib.mjs'

const browser = await chromium.launch()

console.log('1. The CSP header is sent, and the app breaks none of its rules')
{
  const res = await fetch(APP + '/')
  const csp = res.headers.get('content-security-policy-report-only') ?? res.headers.get('content-security-policy') ?? ''
  check(/default-src 'self'/.test(csp) && /frame-ancestors 'self'/.test(csp) && /object-src 'none'/.test(csp), 'a CSP is sent', csp.slice(0, 60))

  const { page } = await signIn(browser, accounts.admin)
  const violations = []
  page.on('console', m => {
    if (/Content Security Policy|\[Report Only\]/i.test(m.text())) {
      violations.push(m.text().slice(0, 200))
    }
  })
  await page.addInitScript(() => document.addEventListener('securitypolicyviolation', e => console.log(`[Report Only] CSP ${e.violatedDirective} ${e.blockedURI}`)))
  for (const path of ['/', '/mitglieder', '/gruppen', '/kalender', '/fotos', '/finanzen', '/verwaltung', '/einstellungen', '/konto']) {
    await page.goto(APP + path)
    await page.waitForLoadState('networkidle')
  }
  check(violations.length === 0, 'no CSP violations on the main pages', violations.slice(0, 6).join(' | '))
}

console.log('2. Signing out revokes the refresh token')
{
  const { page } = await signIn(browser, accounts.parent)
  const stored = await page.evaluate(async () => {
    const cfg = await (await fetch('/config.json')).json()
    const key = Object.keys(localStorage).find(k => k.startsWith('oidc.user:'))
    return { refresh: JSON.parse(localStorage.getItem(key)).refresh_token, client: cfg.oidc.clientId, issuer: cfg.oidc.issuer }
  })
  check(!!stored.refresh, 'a refresh token was issued')
  const tokenEndpoint = `${new URL(stored.issuer).origin}/application/o/token/`
  const refresh = () => fetch(tokenEndpoint, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'refresh_token', client_id: stored.client, refresh_token: stored.refresh }),
  })
  await page.locator('button:has(.mdi-logout)').click()
  await page.getByText('Du hast dich abgemeldet').waitFor({ timeout: 20_000 })
  const res = await refresh()
  check(res.status >= 400, 'the refresh token no longer works after signing out', `status ${res.status}`)
}

await browser.close()
finish()
