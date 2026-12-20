// Website-API (#275): read-only data for building the static website (repo homepage-hugo), with an API token of the organization
// (Verwaltung → Organisation → Website), never with a login. No personal data except names, and names only of persons who agreed in
// Mein Konto, in the form they chose (the database's app.website_* functions decide that).
//   GET /api/website/v1/all                    everything below in one answer
//   GET /api/website/v1/organization           name, short name
//   GET /api/website/v1/groups                 group kinds and the groups shown on the website (leaders, members if listed)
//   GET /api/website/v1/org-chart              offices of the organization chart with names
//   GET /api/website/v1/events?from=&to=       events of the calendars shown on the website (title, time, calendar, groups)
//   GET /api/website/v1/calendars              those calendars
import { createHash } from 'node:crypto'
import { HttpError } from '../errors.js'

const TOKEN = /^Bearer\s+(smsw_[\da-f]{64})$/
const DAY = 24 * 3600 * 1000

export function tokenHash (token) {
  return createHash('sha256').update(token).digest('hex')
}

/** the period of the events: from (default today) to (default a year later), at most three years */
export function eventRange ({ from, to } = {}, now = new Date()) {
  const parse = (value, fallback) => {
    if (value === undefined || value === '') {
      return fallback
    }
    const date = /^\d{4}-\d{2}-\d{2}/.test(String(value)) ? new Date(String(value)) : Number.NaN
    if (Number.isNaN(date.valueOf())) {
      throw new HttpError(400, 'from und to bitte als Datum (JJJJ-MM-TT).')
    }
    return date
  }
  const today = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()))
  const start = parse(from, today)
  const end = parse(to, new Date(start.valueOf() + 365 * DAY))
  if (end <= start || end - start > 3 * 366 * DAY) {
    throw new HttpError(400, 'Der Zeitraum muss nach from enden und darf höchstens drei Jahre lang sein.')
  }
  return { start, end }
}

export default async function website (app, { db }) {
  /** the organization of the token; every use is noted (Verwaltung shows "zuletzt benutzt") */
  async function organizationOf (req) {
    const match = TOKEN.exec(req.headers.authorization ?? '')
    if (!match) {
      throw new HttpError(401, 'API-Token fehlt oder ist ungültig.')
    }
    const [row] = await db.asService(tx => tx`
      update public.api_tokens set last_used_at = now()
      where token_hash = ${tokenHash(match[1])} and revoked_at is null returning organization_id`)
    if (!row) {
      throw new HttpError(401, 'API-Token fehlt oder ist ungültig.')
    }
    return row.organization_id
  }

  const data = org => db.asService(tx => tx`select app.website_data(${org}) as d`).then(([r]) => r.d)
  const events = (org, query) => {
    const { start, end } = eventRange(query)
    return db.asService(tx => tx`select app.website_events(${org}, ${start}, ${end}) as e`).then(([r]) => r.e)
  }
  const calendars = org => db.asService(tx => tx`select app.website_calendars(${org}) as c`).then(([r]) => r.c)

  // fresh data on every build, nothing kept by caches on the way
  app.addHook('onRequest', async (_req, reply) => {
    reply.header('cache-control', 'no-store')
  })

  app.get('/api/website/v1/all', async req => {
    const org = await organizationOf(req)
    const [d, e, c] = await Promise.all([data(org), events(org, req.query), calendars(org)])
    return { ...d, calendars: c, events: e, generated_at: new Date().toISOString() }
  })
  app.get('/api/website/v1/organization', async req => (await data(await organizationOf(req))).organization)
  app.get('/api/website/v1/groups', async req => {
    const d = await data(await organizationOf(req))
    return { kinds: d.kinds, groups: d.groups }
  })
  app.get('/api/website/v1/org-chart', async req => {
    const d = await data(await organizationOf(req))
    return { positions: d.positions, groups: d.groups.map(g => ({ id: g.id, parent_id: g.parent_id, name: g.name, kind: g.kind, leaders: g.leaders })) }
  })
  app.get('/api/website/v1/events', async req => events(await organizationOf(req), req.query))
  app.get('/api/website/v1/calendars', async req => calendars(await organizationOf(req)))
}
