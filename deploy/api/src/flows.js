// Authentik's flows (change name/e-mail/password, second factors, registration, password reset, invitation) run here,
// on the server, so the app can show them in its own design: every session holds an Authentik cookie jar of its own, the browser only
// ever talks to sms-api. Passwords are passed through to Authentik and neither stored nor logged.
//
// Two kinds of sessions:
//   public  registration, password reset, invitation (no login needed)
//   account the signed-in login's own security page: the person confirms with the password (and second factor) first,
//           then ("unlocked") may run the settings flows and manage the second factors. The sms-platform service account
//           cannot do any of this; it is the person's own Authentik session.
import { randomBytes } from 'node:crypto'
import { isIP } from 'node:net'

export class FlowError extends Error {
  constructor (status, message) {
    super(message)
    this.status = status
  }
}

/** flows a person may run on their own account once unlocked (security keys belong to Authentik's address in the browser: not here) */
export const ACCOUNT_FLOWS = {
  profile: 'default-user-settings-flow',
  password: 'default-password-change',
  totp: 'default-authenticator-totp-setup',
  static: 'default-authenticator-static-setup',
}

const LOGIN_FLOW = 'default-authentication-flow'
const IDLE_MS = 15 * 60 * 1000
const MAX_AGE_MS = 40 * 60 * 1000
const UNLOCK_MS = 10 * 60 * 1000
const MAX_STEPS = 60
const MAX_PUBLIC = 200
const MAX_PER_LOGIN = 3
const START_WINDOW_MS = 10 * 60 * 1000
const MAX_STARTS = 15
const MAX_ACCOUNT_STARTS = 10
// wrong passwords, unknown identifiers and wrong second factors (#238): per session, per login and per client
const FAIL_WINDOW_MS = 15 * 60 * 1000
const MAX_FAILS_SESSION = 5
const MAX_FAILS_LOGIN = 8
const MAX_FAILS_CLIENT = 25
const GUESSED_STAGES = new Set(['ak-stage-password', 'ak-stage-identification', 'ak-stage-authenticator-validate'])

/** what the browser needs from a challenge: no background pictures, no avatars */
export function cleanChallenge (challenge) {
  const { flow_info: info, ...rest } = challenge
  delete rest.pending_user_avatar
  if (rest.component === 'xak-flow-redirect') {
    return { component: 'done', to: rest.to }
  }
  return { ...rest, title: info?.title ?? '' }
}

export function createFlows ({ url, invitationFlow = 'sms-invitation', registrationFlow = 'enrollment-approval', fetchImpl = fetch, now = () => Date.now() }) {
  const base = url.replace(/\/$/, '')
  const sessions = new Map()
  const starts = new Map()
  const fails = new Map()

  const failuresOf = key => (fails.get(key) ?? []).filter(t => now() - t < FAIL_WINDOW_MS)
  function locked (key, max) {
    return failuresOf(key).length >= max
  }
  function addFailure (key) {
    const times = failuresOf(key)
    times.push(now())
    fails.delete(key)
    fails.set(key, times)
    // never wipe all counters: expired ones go, then the oldest
    if (fails.size > 20_000) {
      for (const [k, v] of fails) {
        if (v.every(t => now() - t >= FAIL_WINDOW_MS) || fails.size > 20_000) {
          fails.delete(k)
        }
      }
    }
  }
  const TOO_MANY_FAILS = 'Zu viele Fehlversuche. Bitte warte ein paar Minuten.'

  function throttle (key, max = MAX_STARTS) {
    const recent = (starts.get(key) ?? []).filter(t => now() - t < START_WINDOW_MS)
    if (recent.length >= max) {
      throw new FlowError(429, 'Zu viele Versuche. Bitte warte ein paar Minuten.')
    }
    recent.push(now())
    starts.set(key, recent)
  }

  function sweep () {
    for (const [id, s] of sessions) {
      if (now() - s.touched > IDLE_MS || now() - s.created > MAX_AGE_MS) {
        sessions.delete(id)
      }
    }
    for (const [key, times] of starts) {
      if (times.every(t => now() - t >= START_WINDOW_MS)) {
        starts.delete(key)
      }
    }
    for (const [key, times] of fails) {
      if (times.every(t => now() - t >= FAIL_WINDOW_MS)) {
        fails.delete(key)
      }
    }
  }

  async function call (s, method, path, body, hops = 0) {
    const headers = { accept: 'application/json', referer: `${base}/`, origin: base }
    if (body !== undefined) {
      headers['content-type'] = 'application/json'
    }
    const cookie = [...s.jar].map(([k, v]) => `${k}=${v}`).join('; ')
    if (cookie) {
      headers.cookie = cookie
    }
    // the person's address, so Authentik's own limits and event log see them and not the server (Caddy trusts it from here)
    if (isIP(s.ip ?? '')) {
      headers['x-forwarded-for'] = s.ip
    }
    if (s.jar.has('authentik_csrf')) {
      headers['x-authentik-csrf'] = s.jar.get('authentik_csrf')
    }
    const res = await fetchImpl(base + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body), redirect: 'manual' })
    for (const line of res.headers.getSetCookie?.() ?? []) {
      const [pair] = line.split(';')
      const at = pair.indexOf('=')
      const name = pair.slice(0, at).trim()
      const value = pair.slice(at + 1).trim()
      if (/max-age=0|expires=thu, 01 jan 1970/i.test(line) || value === '') {
        s.jar.delete(name)
      } else {
        s.jar.set(name, value)
      }
    }
    // after a step Authentik answers 302 to the same address: the next challenge is a GET away
    if ([301, 302, 303].includes(res.status)) {
      const target = new URL(res.headers.get?.('location') ?? '', base)
      if (hops >= 3 || target.origin !== new URL(base).origin || !target.pathname.startsWith('/api/v3/')) {
        throw new FlowError(502, 'Authentik hat unerwartet geantwortet. Bitte versuch es später noch einmal.')
      }
      return call(s, 'GET', target.pathname + target.search, undefined, hops + 1)
    }
    if (res.status === 204) {
      return null
    }
    const text = await res.text()
    let data = null
    try {
      data = JSON.parse(text)
    } catch {
      // not JSON (an error page)
    }
    if (!res.ok || data === null) {
      throw new FlowError(res.status === 429 ? 429 : 502, 'Authentik hat die Anfrage nicht angenommen. Bitte versuch es später noch einmal.')
    }
    return data
  }

  const executor = (slug, query = '') => `/api/v3/flows/executor/${encodeURIComponent(slug)}/?query=${encodeURIComponent(query)}`

  async function run (s, slug, body, query) {
    return call(s, body === undefined ? 'GET' : 'POST', executor(slug, query), body)
  }

  function view (s, challenge) {
    return { id: s.id, unlocked: s.unlockedUntil > now(), challenge: challenge ? cleanChallenge(challenge) : null }
  }

  function create (props) {
    sweep()
    const id = randomBytes(24).toString('base64url')
    const s = { id, jar: new Map(), created: now(), touched: now(), steps: 0, fails: 0, unlockedUntil: 0, flow: null, query: '', ...props }
    sessions.set(id, s)
    return s
  }

  function find (id, { sub = null } = {}) {
    const s = sessions.get(id)
    if (s && (now() - s.touched > IDLE_MS || now() - s.created > MAX_AGE_MS)) {
      sessions.delete(id)
    }
    if (!sessions.has(id) || s.sub !== sub) {
      throw new FlowError(404, 'Die Sitzung ist abgelaufen. Bitte fang noch einmal von vorn an.')
    }
    s.touched = now()
    return s
  }

  /** the next challenge after a step; a finished login flow turns the account session into an unlocked one */
  async function advance (s, challenge) {
    if (challenge.component !== 'xak-flow-redirect') {
      return view(s, challenge)
    }
    if (s.flow === LOGIN_FLOW) {
      // only the login's own Authentik account may end up in this session
      const me = (await call(s, 'GET', '/api/v3/core/users/me/')).user
      if (me?.pk !== s.expectedPk) {
        sessions.delete(s.id)
        throw new FlowError(403, 'Die Anmeldung gehört nicht zu diesem Konto.')
      }
      s.unlockedUntil = now() + UNLOCK_MS
    }
    s.flow = null
    return view(s, challenge)
  }

  return {
    /** registration, password reset and invitation, without a login */
    async openPublic ({ flow, token, ip }) {
      throttle(ip)
      if (locked(`ip:${ip}`, MAX_FAILS_CLIENT)) {
        throw new FlowError(429, TOO_MANY_FAILS)
      }
      sweep()
      if ([...sessions.values()].filter(s => s.sub === null).length >= MAX_PUBLIC) {
        throw new FlowError(429, 'Gerade sind zu viele Vorgänge offen. Bitte versuch es gleich noch einmal.')
      }
      const slug = { registration: registrationFlow, recovery: 'default-recovery-flow', invitation: invitationFlow }[flow]
      if (!slug) {
        throw new FlowError(400, 'Unbekannter Ablauf.')
      }
      if (flow === 'invitation' && !/^[\w-]{8,64}$/.test(token ?? '')) {
        throw new FlowError(400, 'Die Einladung ist ungültig.')
      }
      const s = create({ sub: null, ip, flow: slug, query: flow === 'invitation' ? `itoken=${token}` : '' })
      return view(s, await run(s, slug, undefined, s.query))
    },

    /**
     * the security page of the signed-in login: starts the login flow for its e-mail address, so that only the
     * password (and second factor) is asked
     */
    async openAccount ({ sub, email, pk, ip = '' }) {
      if (locked(`login:${sub}`, MAX_FAILS_LOGIN) || locked(`ip:${ip}`, MAX_FAILS_CLIENT)) {
        throw new FlowError(429, TOO_MANY_FAILS)
      }
      // per login, not per address: a whole group may share one connection
      throttle(`login:${sub}`, MAX_ACCOUNT_STARTS)
      sweep()
      const mine = [...sessions.values()].filter(s => s.sub === sub)
      if (mine.length >= MAX_PER_LOGIN) {
        sessions.delete(mine.toSorted((a, b) => a.touched - b.touched)[0].id)
      }
      const s = create({ sub, ip, flow: LOGIN_FLOW, expectedPk: pk })
      let challenge = await run(s, LOGIN_FLOW)
      if (challenge.component === 'ak-stage-identification') {
        challenge = await run(s, LOGIN_FLOW, { component: 'ak-stage-identification', uid_field: email })
      }
      return advance(s, challenge)
    },

    /** one step of the running flow: the person's answer to the challenge shown last */
    async step (id, answer, { sub = null, ip = '' } = {}) {
      const s = find(id, { sub })
      if (locked(`ip:${ip}`, MAX_FAILS_CLIENT) || (sub && locked(`login:${sub}`, MAX_FAILS_LOGIN))) {
        sessions.delete(id)
        throw new FlowError(429, TOO_MANY_FAILS)
      }
      s.ip = ip || s.ip
      if (!s.flow) {
        throw new FlowError(409, 'Es läuft gerade kein Ablauf.')
      }
      if (++s.steps > MAX_STEPS) {
        sessions.delete(id)
        throw new FlowError(429, 'Zu viele Schritte. Bitte fang noch einmal von vorn an.')
      }
      if (typeof answer?.component !== 'string') {
        throw new FlowError(400, 'Die Antwort ist unvollständig.')
      }
      const challenge = await run(s, s.flow, answer, s.query)
      // a refused password, identifier or second factor counts against the session, the login and the client
      if (GUESSED_STAGES.has(challenge.component) && Object.keys(challenge.response_errors ?? {}).length > 0) {
        addFailure(`ip:${ip}`)
        if (sub) {
          addFailure(`login:${sub}`)
        }
        if (++s.fails >= MAX_FAILS_SESSION) {
          sessions.delete(id)
          throw new FlowError(429, TOO_MANY_FAILS)
        }
      }
      return advance(s, challenge)
    },

    /** starts one of the person's own flows (unlocked sessions only) */
    async startAccountFlow (id, name, { sub }) {
      const s = find(id, { sub })
      if (s.unlockedUntil <= now()) {
        throw new FlowError(403, 'Bitte bestätige dich zuerst mit deinem Passwort.')
      }
      const slug = ACCOUNT_FLOWS[name]
      if (!slug) {
        throw new FlowError(400, 'Unbekannter Ablauf.')
      }
      s.flow = slug
      s.steps = 0
      s.unlockedUntil = now() + UNLOCK_MS
      return advance(s, await run(s, slug))
    },

    /** the person's second factors, through the person's own session */
    async devices (id, { sub }) {
      const s = unlocked(id, sub)
      return (await call(s, 'GET', '/api/v3/authenticators/all/')).map(d => ({
        kind: /authenticator_([a-z]+)\./.exec(d.meta_model_name ?? '')?.[1] ?? '',
        pk: String(d.pk), name: d.name, created: d.created, last_used: d.last_used,
      }))
    },

    async deleteDevice (id, kind, pk, { sub }) {
      if (!['totp', 'webauthn', 'static'].includes(kind) || !/^\d+$/.test(pk)) {
        throw new FlowError(400, 'Unbekanntes Gerät.')
      }
      await call(unlocked(id, sub), 'DELETE', `/api/v3/authenticators/${kind}/${pk}/`)
    },

    async me (id, { sub }) {
      return (await call(unlocked(id, sub), 'GET', '/api/v3/core/users/me/')).user
    },

    close (id, { sub = null } = {}) {
      if (sessions.get(id)?.sub === sub) {
        sessions.delete(id)
      }
    },
  }

  function unlocked (id, sub) {
    const s = find(id, { sub })
    if (s.unlockedUntil <= now()) {
      throw new FlowError(403, 'Bitte bestätige dich zuerst mit deinem Passwort.')
    }
    s.unlockedUntil = now() + UNLOCK_MS
    return s
  }
}
