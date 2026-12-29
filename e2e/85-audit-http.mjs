// Nachprüfung des Audits über HTTP mit echten Wegwerf-Logins (#11): was das Audit nur in der Datenbank nachstellen konnte.
//   T-02  eine Login-E-Mail, die zufällig bei einem Mitglied eingetragen ist, verknüpft nichts
//   T-12  falsche Passwörter im Flow-Runner der App werden gezählt und gesperrt; S-5: Authentik sperrt ein Login nach fünf Fehlversuchen 15 Minuten
//   T-07  das Speicherziel stellt nur eine Plattform-Administration ein, nicht die Administration einer Organisation
//   T-30  Realtime mit Login: ein Elternteil bekommt Änderungen der eigenen Familie, nicht die einer anderen
//   IDOR  fremde Datensätze über REST und sms-api, gefälschte und fremde Token
// Alles Geänderte wird zurückgesetzt; die Fehlversuche zählen gegen die Konten "helper" und "nobody" (accounts.py cleanup löscht die Sperre).
import { chromium } from 'playwright'
import { accounts, APP, AUTH, check, finish, rest, restWrite, signIn } from './lib.mjs'

const browser = await chromium.launch()
const admin = await signIn(browser, accounts.admin)

// ------------------------------------------------------------------------------------------------
console.log('1. T-02: an e-mail address alone links nothing')
{
  const [person] = await rest(admin.page, 'persons?select=id,email&order=last_name.desc&limit=1')
  const before = person.email
  await restWrite(admin.page, 'PATCH', `persons?id=eq.${person.id}`, { email: accounts.nobody.email })
  try {
    const { page } = await signIn(browser, accounts.nobody, undefined, 'Dein Login ist noch keinem Mitglied zugeordnet')
    check(true, 'a login whose e-mail is stored at a member is still not linked to it')
    const seen = await rest(page, 'persons?select=id')
    check(seen.length === 0, 'and sees no member', String(seen.length))
    const me = await page.evaluate(async () => {
      const key = Object.keys(localStorage).find(k => k.startsWith('oidc.user:'))
      const token = JSON.parse(localStorage.getItem(key)).access_token
      const res = await fetch('/rest/v1/rpc/me', { method: 'POST', headers: { 'authorization': `Bearer ${token}`, 'content-type': 'application/json' }, body: '{}' })
      return res.json()
    })
    check((me.persons ?? []).length === 0, 'me() names no person', JSON.stringify(me.persons))
    await page.context().close()
  } finally {
    await restWrite(admin.page, 'PATCH', `persons?id=eq.${person.id}`, { email: before })
  }
}

// ------------------------------------------------------------------------------------------------
console.log('2. T-12: wrong passwords in the app\'s flow runner')
{
  const { page } = await signIn(browser, accounts.helper)
  const call = (method, path, body) => page.evaluate(async ([method, path, body]) => {
    const key = Object.keys(localStorage).find(k => k.startsWith('oidc.user:'))
    const token = JSON.parse(localStorage.getItem(key)).access_token
    const res = await fetch(path, { method, headers: { 'authorization': `Bearer ${token}`, 'content-type': 'application/json' }, body: JSON.stringify(body ?? {}) })
    return { status: res.status, body: await res.json().catch(() => ({})) }
  }, [method, path, body])
  // Authentik itself ends a login run after five wrong passwords (access denied); the app counts every refused password against the session,
  // the login and the client, so whichever comes first ends the run, and eight within 15 minutes block the login in new sessions too
  const runs = []
  for (let n = 0; n < 2; n++) {
    const opened = await call('POST', '/api/account/security')
    if (n === 0) {
      check(opened.status === 200 && opened.body.challenge?.component === 'ak-stage-password', 'the security page asks for the password', `${opened.status} ${opened.body.challenge?.component}`)
    }
    const seen = []
    for (let i = 0; i < 6; i++) {
      const r = await call('POST', `/api/account/security/${opened.body.id}/step`, { component: 'ak-stage-password', password: `falsch-${n}-${i}` })
      seen.push(r.status === 200 ? r.body.challenge?.component : r.status)
      if (r.status !== 200 || r.body.challenge?.component !== 'ak-stage-password') {
        break
      }
    }
    runs.push(seen)
  }
  check(runs.every(seen => seen.length <= 5 && seen.at(-1) !== 'ak-stage-password'), 'a run ends after at most five wrong passwords', JSON.stringify(runs))
  const blocked = await call('POST', '/api/account/security')
  // whichever counts first locks: sms-api after eight refused passwords (429), or Authentik's reputation gate after five (S-5)
  const locked = blocked.status === 429 || (blocked.status === 200 && blocked.body.challenge?.component === 'ak-stage-access-denied')
  check(locked, 'after the refused passwords the login is blocked for a while, also in a new session', `${blocked.status} ${blocked.body.error ?? blocked.body.challenge?.component ?? ''}`)
  await page.context().close()
}

console.log('2b. S-5: Authentik locks a login after five wrong passwords (blueprint login-reputation-gate.yaml)')
{
  // one run per attempt, each with its own cookie jar: the lock has to hold across runs
  async function attempt (password) {
    const jar = new Map()
    const flow = `${AUTH}/api/v3/flows/executor/default-authentication-flow/?query=`
    async function ak (body) {
      const res = await fetch(flow, {
        method: body ? 'POST' : 'GET',
        headers: { 'content-type': 'application/json', ...(jar.size > 0 ? { cookie: [...jar].map(([k, v]) => `${k}=${v}`).join('; ') } : {}) },
        body: body ? JSON.stringify(body) : undefined,
        redirect: 'manual',
      })
      for (const c of res.headers.getSetCookie?.() ?? []) {
        const [pair] = c.split(';')
        const i = pair.indexOf('=')
        jar.set(pair.slice(0, i), pair.slice(i + 1))
      }
      return res.status === 302 ? ak() : res.json()
    }
    await ak()
    const c = await ak({ component: 'ak-stage-identification', uid_field: accounts.nobody.email })
    if (c.component !== 'ak-stage-password') {
      return c.component
    }
    const after = await ak({ component: 'ak-stage-password', password })
    return after.component === 'ak-stage-password' ? 'wrong' : after.component
  }
  const results = []
  for (let i = 0; i < 7; i++) {
    results.push(await attempt(`falsch-${i}`))
  }
  check(results.slice(0, 5).every(r => r === 'wrong') && results.at(-1) === 'ak-stage-access-denied', 'after five wrong passwords the next runs are refused', results.join(','))
  check(await attempt(accounts.nobody.password) === 'ak-stage-access-denied', 'and so is the right password, while the lock lasts')
}

// ------------------------------------------------------------------------------------------------
console.log('3. T-07: the storage target is the platform\'s')
{
  const org = (await rest(admin.page, 'organizations?select=id'))[0].id
  const r = await admin.page.evaluate(async org => {
    const key = Object.keys(localStorage).find(k => k.startsWith('oidc.user:'))
    const token = JSON.parse(localStorage.getItem(key)).access_token
    const res = await fetch('/api/admin/storage/target/test', {
      method: 'POST', headers: { 'authorization': `Bearer ${token}`, 'content-type': 'application/json' },
      body: JSON.stringify({ org, target: { kind: 'webdav', url: 'https://example.org/dav', user: 'a\nb', password: 'x' } }),
    })
    const missing = await fetch('/api/admin/storage/target/test', { method: 'POST', headers: { 'authorization': `Bearer ${token}`, 'content-type': 'application/json' }, body: '{}' })
    return [res.status, missing.status]
  }, org)
  check(r[0] === 403, 'an organisation administrator may not test or set the storage target', String(r[0]))
  check(r[1] === 400, 'a request without organization is refused as such (not a server error)', String(r[1]))
}

// ------------------------------------------------------------------------------------------------
console.log('4. T-30: Realtime with a login')
{
  const parent = await signIn(browser, accounts.parent)
  const own = await rest(parent.page, 'persons?select=id,nickname&order=last_name&limit=1')
  const other = await signIn(browser, accounts.other)
  const foreign = await rest(other.page, 'persons?select=id,nickname&limit=1')
  check(own.length === 1 && foreign.length === 1 && own[0].id !== foreign[0].id, 'two families, one person each')
  const anonKey = (await (await fetch(`${APP}/config.json`)).json()).supabase.anonKey
  // the socket: raw Phoenix protocol, as realtime-js speaks it (apikey = the access token, #16)
  const listening = parent.page.evaluate(async ([anonKey, ms]) => {
    const key = Object.keys(localStorage).find(k => k.startsWith('oidc.user:'))
    const token = JSON.parse(localStorage.getItem(key)).access_token
    const url = `${location.origin.replace('http', 'ws')}/realtime/v1/websocket?apikey=${encodeURIComponent(token)}&vsn=1.0.0`
    const seen = []
    let joined = false
    const ws = new WebSocket(url)
    await new Promise((resolve, reject) => {
      ws.addEventListener('open', resolve)
      ws.addEventListener('error', () => reject(new Error('socket')))
    })
    ws.addEventListener('message', ev => {
      const m = JSON.parse(ev.data)
      if (m.event === 'phx_reply' && m.ref === '1') {
        joined = m.payload?.status === 'ok'
      }
      if (m.event === 'postgres_changes') {
        seen.push(m.payload?.data?.record?.id ?? m.payload?.data?.old_record?.id)
      }
    })
    ws.send(JSON.stringify({
      topic: 'realtime:audit', event: 'phx_join', ref: '1', join_ref: '1',
      payload: { config: { broadcast: { self: false }, presence: { key: '' }, postgres_changes: [{ event: 'UPDATE', schema: 'public', table: 'persons' }] }, access_token: token },
    }))
    void anonKey
    await new Promise(r => setTimeout(r, ms))
    ws.close()
    return { joined, seen }
  }, [anonKey, 9000])
  // wait until the subscription is set up, then change one person of each family (and back)
  await new Promise(r => setTimeout(r, 3000))
  for (const p of [own[0], foreign[0]]) {
    await restWrite(admin.page, 'PATCH', `persons?id=eq.${p.id}`, { nickname: 'E2E Realtime' })
    await restWrite(admin.page, 'PATCH', `persons?id=eq.${p.id}`, { nickname: p.nickname })
  }
  const result = await listening
  check(result.joined, 'the parent joins the channel with the access token')
  check(result.seen.includes(own[0].id), 'and gets the change of the own family', JSON.stringify(result.seen))
  check(!result.seen.includes(foreign[0].id), 'but not the change of another family')
  // without a login: the public key is refused when connecting (#16)
  const anon = await new Promise(resolve => {
    const ws = new WebSocket(`${APP.replace('http', 'ws')}/realtime/v1/websocket?apikey=${encodeURIComponent(anonKey)}&vsn=1.0.0`)
    ws.addEventListener('open', () => {
      ws.close()
      resolve('open')
    })
    ws.addEventListener('error', () => resolve('refused'))
    setTimeout(() => resolve('timeout'), 8000)
  })
  check(anon !== 'open', 'the public key alone does not connect', anon)

  // ----------------------------------------------------------------------------------------------
  console.log('5. IDOR: another family\'s records')
  const org = (await rest(parent.page, 'organizations?select=id'))[0].id
  const res = await parent.page.evaluate(async ([id, org]) => {
    const key = Object.keys(localStorage).find(k => k.startsWith('oidc.user:'))
    const token = JSON.parse(localStorage.getItem(key)).access_token
    const h = { 'authorization': `Bearer ${token}`, 'content-type': 'application/json' }
    const read = (await (await fetch(`/rest/v1/persons?id=eq.${id}&select=id`, { headers: h })).json()).length
    const patch = (await fetch(`/rest/v1/persons?id=eq.${id}`, { method: 'PATCH', headers: { ...h, prefer: 'return=representation' }, body: JSON.stringify({ nickname: 'x' }) }).then(r => r.json())).length
    const sensitive = await (await fetch('/api/sensitive/persons', { method: 'POST', headers: h, body: JSON.stringify({ org, ids: [id] }) })).json()
    const exported = (await fetch(`/api/privacy/persons/${id}/export`, { headers: h })).status
    return { rest: read, patch, sensitive: Object.keys(sensitive.persons ?? {}).length, export: exported }
  }, [foreign[0].id, org])
  check(res.rest === 0, 'REST: the other family\'s person is not readable', JSON.stringify(res))
  check(res.patch === 0, 'and not writable')
  check(res.sensitive === 0, 'sms-api: no health or bank data of another family', String(res.sensitive))
  check([403, 404].includes(res.export), 'and no data export of another family', String(res.export))

  console.log('6. Tokens: forged, foreign, none')
  const forged = await parent.page.evaluate(async () => {
    const key = Object.keys(localStorage).find(k => k.startsWith('oidc.user:'))
    const token = JSON.parse(localStorage.getItem(key)).access_token
    const [h, p, s] = token.split('.')
    const b64 = o => btoa(JSON.stringify(o)).replaceAll('=', '').replaceAll('+', '-').replaceAll('/', '_')
    const claims = JSON.parse(atob(p.replaceAll('-', '+').replaceAll('_', '/')))
    const variants = {
      // more rights in the claims, signature of the original
      elevated: `${h}.${b64({ ...claims, sms: { ...claims.sms, roles: { silberfuechse: ['admin'] } } })}.${s}`,
      none: `${b64({ alg: 'none', typ: 'JWT' })}.${p}.`,
      // the RS256 token re-labelled as HS256 (algorithm confusion)
      confused: `${b64({ ...JSON.parse(atob(h.replaceAll('-', '+').replaceAll('_', '/'))), alg: 'HS256' })}.${p}.${s}`,
    }
    const out = {}
    for (const [name, t] of Object.entries(variants)) {
      out[`rest-${name}`] = (await fetch('/rest/v1/persons?select=id&limit=1', { headers: { authorization: `Bearer ${t}` } })).status
      out[`api-${name}`] = (await fetch('/api/version', { headers: { authorization: `Bearer ${t}` } })).status
      out[`storage-${name}`] = (await fetch('/storage/v1/bucket', { headers: { authorization: `Bearer ${t}` } })).status
    }
    out['api-none-header'] = (await fetch('/api/version')).status
    return out
  })
  check(Object.entries(forged).every(([k, v]) => k.startsWith('rest') || k.startsWith('storage') ? [400, 401, 403].includes(v) : v === 401),
    'every forged token is refused by PostgREST, Storage and sms-api', JSON.stringify(forged))
}

await browser.close()
finish()
