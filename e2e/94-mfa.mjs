// Zweiter Faktor für Gesundheits- und Bankdaten anderer (#117). `nomfa` has the Administration's rights but signed in without a
// second factor: others' health data answer 403 mfa_required and the app shows the dialog; `other` (no second factor either)
// still sees the own household's; `admin` (static code at sign-in, see accounts.py) sees others' data.
import { chromium } from 'playwright'
import { accounts, APP, check, finish, rest, shot, signIn } from './lib.mjs'

/** an sms-api call that returns status and answer instead of throwing */
function call (page, method, path, body) {
  return page.evaluate(async ([method, path, body]) => {
    const key = Object.keys(localStorage).find(k => k.startsWith('oidc.user:'))
    const token = JSON.parse(localStorage.getItem(key)).access_token
    const res = await fetch(path, { method, headers: { 'authorization': `Bearer ${token}`, 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined })
    return { status: res.status, body: await res.json().catch(() => ({})) }
  }, [method, path, body])
}

const browser = await chromium.launch()

console.log('1. With a second factor (admin)')
const admin = await signIn(browser, accounts.admin)
const [org] = await rest(admin.page, 'organizations?select=id&slug=eq.silberfuechse')
const [someone] = await rest(admin.page, 'person_details?select=person_id&section=eq.health&data=neq.{}&limit=1')
const withMfa = await call(admin.page, 'POST', '/api/sensitive/persons', { org: org.id, ids: [someone.person_id], sections: ['health'], purpose: 'e2e' })
check(withMfa.status === 200 && Object.keys(withMfa.body.persons ?? {}).length === 1, 'others\' health data are readable', String(withMfa.status))
await admin.page.context().close()

console.log('2. Without a second factor (nomfa, the same rights)')
const nomfa = await signIn(browser, accounts.nomfa)
const refused = await call(nomfa.page, 'POST', '/api/sensitive/persons', { org: org.id, ids: [someone.person_id], sections: ['health'], purpose: 'e2e' })
check(refused.status === 403 && refused.body.code === 'mfa_required', 'others\' health data answer 403 mfa_required', JSON.stringify(refused))
const all = await call(nomfa.page, 'POST', '/api/sensitive/persons', { org: org.id, sections: ['health', 'bank'], purpose: 'e2e' })
check(all.status === 403, 'a list of everybody\'s data too')
const write = await call(nomfa.page, 'PUT', `/api/sensitive/persons/${someone.person_id}/health`, { data: {} })
check(write.status === 403 && write.body.code === 'mfa_required', 'writing others\' health data too')

await nomfa.page.goto(`${APP}/mitglieder/${someone.person_id}`)
const dialog = nomfa.page.locator('.v-overlay--active .v-card:has-text("Zweiter Faktor nötig")')
await dialog.waitFor({ timeout: 15_000 })
check(true, 'the member page shows the dialog')
await shot(nomfa.page, '94-mfa-dialog')
check(await dialog.getByRole('button', { name: 'Neu anmelden' }).count() === 1, 'it offers to sign in again')
await dialog.getByRole('button', { name: 'Zweiten Faktor einrichten' }).click()
await nomfa.page.waitForURL(u => u.pathname === '/konto' && u.search.includes('zweiter-faktor'), { timeout: 10_000 })
check(true, '"Zweiten Faktor einrichten" leads to Mein Konto')
await nomfa.page.context().close()

console.log('3. The own household without a second factor (other)')
const owner = await signIn(browser, accounts.other)
const own = await call(owner.page, 'POST', '/api/sensitive/persons', { org: org.id, sections: ['health', 'bank'], purpose: 'e2e' })
check(own.status === 200, 'the own household\'s data stay readable', String(own.status))
const ownExport = await call(owner.page, 'GET', '/api/privacy/me/export')
check(ownExport.status === 200, 'the own Datenauskunft too')
check(owner.errors.length === 0, 'no request errors (other)', owner.errors.join(' / '))
await owner.page.context().close()

await browser.close()
finish()
