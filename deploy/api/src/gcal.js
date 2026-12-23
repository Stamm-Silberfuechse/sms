// Google Calendar for the one-way copy SMS → Google (#8): a service account (its JSON key, uploaded by an administrator) signs a JWT,
// trades it for an access token and writes events into the calendars shared with it. No Google library: three REST calls.
// GOOGLE_TOKEN_URL / GOOGLE_CALENDAR_API point elsewhere in tests.
import { createSign } from 'node:crypto'

const SCOPE = 'https://www.googleapis.com/auth/calendar.events'
const TOKEN_URL = process.env.GOOGLE_TOKEN_URL || 'https://oauth2.googleapis.com/token'
const API = (process.env.GOOGLE_CALENDAR_API || 'https://www.googleapis.com/calendar/v3').replace(/\/$/, '')

export class GoogleError extends Error {
  constructor (status, message) {
    super(message)
    this.status = status
  }
}

/** the parts of a service account key the copy needs, or an error text (German, shown to the administrator) */
export function parseServiceAccount (text) {
  let key
  try {
    key = JSON.parse(String(text))
  } catch {
    return { error: 'Das ist keine JSON-Datei.' }
  }
  if (key?.type !== 'service_account' || typeof key.client_email !== 'string' || typeof key.private_key !== 'string') {
    return { error: 'Das ist kein Schlüssel eines Google-Dienstkontos (type "service_account" mit client_email und private_key).' }
  }
  if (!key.private_key.includes('PRIVATE KEY')) {
    return { error: 'Der private Schlüssel in der Datei ist unvollständig.' }
  }
  return { key: { client_email: key.client_email, private_key: key.private_key, token_uri: key.token_uri } }
}

const b64url = value => Buffer.from(typeof value === 'string' ? value : JSON.stringify(value)).toString('base64url')

/** a client for one service account; the access token is kept until shortly before it expires */
export function createGoogleCalendar (key, { fetchImpl = fetch, now = () => Date.now(), wait = ms => new Promise(r => setTimeout(r, ms)) } = {}) {
  let token = null
  let expires = 0

  async function accessToken () {
    if (token && now() < expires - 60_000) {
      return token
    }
    const iat = Math.floor(now() / 1000)
    const head = `${b64url({ alg: 'RS256', typ: 'JWT' })}.${b64url({ iss: key.client_email, scope: SCOPE, aud: TOKEN_URL, iat, exp: iat + 3600 })}`
    const signature = createSign('RSA-SHA256').update(head).sign(key.private_key, 'base64url')
    const response = await fetchImpl(TOKEN_URL, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: `${head}.${signature}` }),
    })
    const body = await response.json().catch(() => ({}))
    if (!response.ok || !body.access_token) {
      throw new GoogleError(response.status, `Anmeldung bei Google fehlgeschlagen: ${body.error_description || body.error || response.status}`)
    }
    token = body.access_token
    expires = now() + Number(body.expires_in ?? 3600) * 1000
    return token
  }

  // Google limits calls per minute: on "rate limit" it waits and tries again (1, 2, 4, 8, 16 s)
  const limited = (status, data) => status === 429
    || (status === 403 && /rate ?limit/i.test(`${data.error?.errors?.[0]?.reason ?? ''} ${data.error?.message ?? ''}`))

  async function call (method, path, body) {
    for (let attempt = 0; ; attempt++) {
      const response = await fetchImpl(`${API}${path}`, {
        method,
        headers: { 'authorization': `Bearer ${await accessToken()}`, 'content-type': 'application/json' },
        body: body === undefined ? undefined : JSON.stringify(body),
      })
      if (response.status === 204) {
        return null
      }
      const data = await response.json().catch(() => ({}))
      if (response.ok) {
        return data
      }
      if (limited(response.status, data) && attempt < 5) {
        await wait(1000 * 2 ** attempt)
        continue
      }
      throw new GoogleError(response.status, data.error?.message || `Google antwortet mit ${response.status}`)
    }
  }

  const cal = id => `/calendars/${encodeURIComponent(id)}`
  return {
    /** may the service account write here? (reads the calendar; a calendar not shared with it answers 404) */
    async check (calendarId) {
      try {
        const data = await call('GET', `${cal(calendarId)}/events?maxResults=1`)
        return { ok: true, name: data?.summary ?? '' }
      } catch (error) {
        return { ok: false, error: describe(error, calendarId, key.client_email) }
      }
    },
    insert: (calendarId, event) => call('POST', `${cal(calendarId)}/events`, event),
    /** all events between two instants, series as single events (every page) */
    async list (calendarId, { from, to }) {
      const items = []
      let page = ''
      do {
        const query = new URLSearchParams({ singleEvents: 'true', orderBy: 'startTime', maxResults: '2500', timeMin: from.toISOString(), timeMax: to.toISOString() })
        if (page) {
          query.set('pageToken', page)
        }
        const data = await call('GET', `${cal(calendarId)}/events?${query}`)
        items.push(...(data?.items ?? []))
        page = data?.nextPageToken ?? ''
      } while (page && items.length < 20_000)
      return items
    },
    update: (calendarId, eventId, event) => call('PUT', `${cal(calendarId)}/events/${encodeURIComponent(eventId)}`, event),
    async remove (calendarId, eventId) {
      try {
        await call('DELETE', `${cal(calendarId)}/events/${encodeURIComponent(eventId)}`)
      } catch (error) {
        // already gone (deleted in Google, or the calendar no longer shared): nothing left to remove
        if (error.status !== 404 && error.status !== 410) {
          throw error
        }
      }
    },
  }
}

/** a German text for the administrator */
export function describe (error, calendarId, email) {
  if (error.status === 404) {
    return `Kalender ${calendarId} nicht gefunden: Ist er mit ${email} geteilt („Änderungen an Terminen vornehmen“)?`
  }
  if (error.status === 403) {
    return `Kein Schreibrecht: Teile den Kalender mit ${email} und wähle „Änderungen an Terminen vornehmen“. (${error.message})`
  }
  return error.message
}
