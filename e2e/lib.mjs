// Shared helpers of the browser tests. Accounts and URLs come from /w/env.json (written by run.sh).
import fs from 'node:fs'

export const env = JSON.parse(fs.readFileSync('/w/env.json', 'utf8'))
export const APP = env.app
export const AUTH = env.auth
export const accounts = env.accounts

let failures = 0
export function check (ok, label, extra = '') {
  if (!ok) {
    failures++
  }
  console.log(`${ok ? '  ✓' : '  ✗'} ${label}${extra ? ` (${extra})` : ''}`)
}
export function finish () {
  console.log(failures ? `\n${failures} check(s) FAILED` : '\nall checks passed')
  process.exit(failures ? 1 : 0)
}
fs.mkdirSync('/w/shots', { recursive: true })
export const shot = (page, name) => page.screenshot({ path: `/w/shots/${name}.png`, fullPage: true })
export const dialog = page => page.locator('.v-overlay--active .v-card').last()

/** signs in through Authentik and waits for the overview; collects page and request errors */
const DESKTOP = { width: 1400, height: 1000 }

export async function signIn (browser, account, viewport = DESKTOP, landing = 'Willkommen beim', { tour = false } = {}) {
  const context = await browser.newContext({ viewport, locale: 'de-DE', timezoneId: 'Europe/Berlin' })
  // the introduction is offered at the first sign-in and would cover the pages; only spec 32 wants to see it
  if (!tour) {
    await context.addInitScript(() => {
      try {
        sessionStorage.setItem('sms-no-tour', '1')
      } catch {
        // a sandboxed frame has no storage
      }
    })
  }
  const page = await context.newPage()
  const errors = []
  page.on('pageerror', e => errors.push(String(e).slice(0, 200)))
  // anything the Content-Security-Policy blocks is a bug of the policy or the app (#284)
  page.on('console', m => {
    // Google Fonts in the mail templates' preview stay blocked on purpose: the app sends nothing to Google (sent mails keep them)
    if (m.type() === 'error' && /Content Security Policy/i.test(m.text()) && !m.text().includes('fonts.googleapis.com')) {
      check(false, 'blocked by the Content-Security-Policy', m.text().slice(0, 300))
    }
  })
  page.on('response', r => {
    const deliberate = (r.status() === 403 || r.status() === 409) && r.url().includes('/send')
    if (r.status() >= 400 && r.url().startsWith(APP) && !deliberate && !r.url().includes('/api/public/galleries/nope') && !r.url().includes('/api/geo/')) {
      errors.push(`${r.status()} ${r.request().method()} ${r.url().slice(0, 140)}`)
    }
  })
  await page.goto(APP + '/')
  await page.waitForURL(u => u.hostname === new URL(AUTH).hostname, { timeout: 20_000 })
  await page.locator('input[name=uidField]').fill(account.email)
  await page.locator('button[type=submit]').first().click()
  await page.locator('input[name=uidField]').waitFor({ state: 'detached', timeout: 20_000 })
  await page.locator('input[name=password]').fill(account.password)
  await page.locator('button[type=submit]').first().click()
  if (account.mfa) {
    // accounts with a role have a second factor (#117): Authentik asks for one of their static codes
    const code = page.locator('input[name=code]')
    await code.waitFor({ timeout: 20_000 })
    await code.fill(nextCode(account))
    await page.locator('button[type=submit]').first().click()
  }
  await page.getByText(landing).waitFor({ timeout: 30_000 })
  return { page, errors }
}

/** the next unused static code of an account; a sign-in uses one up, so the count lives in a file shared by all specs of a run */
export function nextCode (account) {
  fs.mkdirSync('/w/mfa', { recursive: true })
  const file = `/w/mfa/${account.email}`
  const used = fs.existsSync(file) ? Number(fs.readFileSync(file, 'utf8')) : 0
  if (used >= account.mfa.length) {
    throw new Error(`no static codes left for ${account.email}`)
  }
  fs.writeFileSync(file, String(used + 1))
  return account.mfa[used]
}

/** a PostgREST GET as the signed-in user */
export function rest (page, path) {
  return page.evaluate(async path => {
    const cfg = await (await fetch('/config.json')).json()
    const key = Object.keys(localStorage).find(k => k.startsWith('oidc.user:'))
    const token = JSON.parse(localStorage.getItem(key)).access_token
    // like the app: while an administrator looks at it as another role, the requests say so
    const viewAs = sessionStorage.getItem('sms-view-as')
    const res = await fetch(`/rest/v1/${path}`, { headers: { apikey: cfg.supabase.anonKey, authorization: `Bearer ${token}`, ...(viewAs ? { 'x-sms-view-as': viewAs } : {}) } })
    return { ok: res.ok, status: res.status, body: await res.json() }
  }, path).then(({ ok, status, body }) => {
    if (!ok) {
      console.log(`  ! GET ${path.split('?', 1)[0]}: ${status} ${JSON.stringify(body).slice(0, 300)}`)
    }
    return body
  })
}

/** a PostgREST write as the signed-in user (POST/PATCH/DELETE); returns the rows */
export function restWrite (page, method, path, body) {
  return page.evaluate(async ([method, path, body]) => {
    const cfg = await (await fetch('/config.json')).json()
    const key = Object.keys(localStorage).find(k => k.startsWith('oidc.user:'))
    const token = JSON.parse(localStorage.getItem(key)).access_token
    const res = await fetch(`/rest/v1/${path}`, {
      method,
      headers: { 'apikey': cfg.supabase.anonKey, 'authorization': `Bearer ${token}`, 'content-type': 'application/json', 'prefer': 'return=representation' },
      body: body ? JSON.stringify(body) : undefined,
    })
    const text = await res.text()
    if (!res.ok) {
      throw new Error(`${method} ${path}: ${res.status} ${text.slice(0, 200)}`)
    }
    return text ? JSON.parse(text) : null
  }, [method, path, body])
}

/** an sms-api call as the signed-in user; returns the JSON answer */
export function apiCall (page, method, path, body) {
  return page.evaluate(async ([method, path, body]) => {
    const key = Object.keys(localStorage).find(k => k.startsWith('oidc.user:'))
    const token = JSON.parse(localStorage.getItem(key)).access_token
    const res = await fetch(path, {
      method,
      headers: { authorization: `Bearer ${token}`, ...(body ? { 'content-type': 'application/json' } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    })
    const text = await res.text()
    if (!res.ok) {
      throw new Error(`${method} ${path}: ${res.status} ${text.slice(0, 200)}`)
    }
    return text ? JSON.parse(text) : null
  }, [method, path, body])
}

export function accessToken (page) {
  return page.evaluate(() => {
    const key = Object.keys(localStorage).find(k => k.startsWith('oidc.user:'))
    return JSON.parse(localStorage.getItem(key)).access_token
  })
}

/** Authentik API as admin (only for test setup, e.g. app access for an invited user) */
export async function authentik (method, path, body) {
  const res = await fetch(`${AUTH}/api/v3${path}`, {
    method, headers: { 'authorization': `Bearer ${process.env.AUTHENTIK_ADMIN_TOKEN}`, 'content-type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
  })
  return res.status === 204 ? null : res.json()
}

/** signs the open signature dialog of a public registration (draws a few strokes) and sends it */
export async function signRegistration (page) {
  const pad = page.locator('[data-test=signature-pad]')
  await pad.waitFor({ timeout: 10_000 })
  // the dialog grows into place first
  await page.waitForTimeout(600)
  const send = page.locator('[data-test=signature-submit]')
  if (!await send.isDisabled()) {
    throw new Error('the registration can be sent without a signature')
  }
  const box = await pad.boundingBox()
  await page.mouse.move(box.x + 30, box.y + box.height * 0.6)
  await page.mouse.down()
  for (let i = 1; i <= 20; i++) {
    await page.mouse.move(box.x + 30 + i * 12, box.y + box.height * (0.45 + 0.2 * Math.sin(i / 2)), { steps: 2 })
  }
  await page.mouse.up()
  await send.click()
}
