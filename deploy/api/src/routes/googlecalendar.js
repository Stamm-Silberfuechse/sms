// Google Calendar copy (#8), for org.admin (Verwaltung → Organisation → Kalender):
//   GET    /api/admin/google-calendar?org=            the service account (address only) and per calendar the link and the last run
//   PUT    /api/admin/google-calendar                 { org, key }: store the service account key (JSON text), encrypted
//   DELETE /api/admin/google-calendar?org=            forget the key (the copies stay in Google, they are no longer updated)
//   POST   /api/admin/google-calendar/check           { org, google_calendar_id }: may the service account write there?
//   POST   /api/admin/google-calendar/sync            { org }: a run now
//   POST   /api/admin/google-calendar/import          { org, source, calendar_id, from, to, apply }: take over the events of an earlier Google
//                                                     calendar into an SMS calendar (#58); without apply only what would come (preview)
// The key never leaves sms-api again.
import { eventFromGoogle } from '../calendar-import.js'
import { berlinDate, GOOGLE_PLACE, syncOrganization } from '../calendar-sync.js'
import { HttpError, requirePermission } from '../errors.js'
import { createGoogleCalendar, describe, parseServiceAccount } from '../gcal.js'

const GOOGLE_ID = /^[\w.@#+-]{3,200}$/
const DATE = /^\d{4}-\d{2}-\d{2}$/

export default async function googleCalendar (app, { db, secrets, appUrl, sync }) {
  const allowed = (req, org) => requirePermission(db, req.claims, org, 'org.admin')
  const settingsOf = org => db.asService(tx => tx`select * from public.google_calendar_settings where organization_id = ${org}`).then(r => r[0])

  async function view (org) {
    const settings = await settingsOf(org)
    const calendars = await db.asService(tx => tx`
      select c.id, c.name, c.google_calendar_id, c.google_details, s.synced_at, coalesce(s.events, 0) as events, coalesce(s.error, '') as error
      from public.calendars c left join public.google_calendar_status s on s.calendar_id = c.id
      where c.organization_id = ${org} order by c.sort, c.name`)
    return {
      configured: Boolean(settings),
      client_email: settings?.client_email ?? '',
      readable: !settings || secrets.decrypt(settings.credentials_enc, GOOGLE_PLACE(org)) !== null,
      can_store: secrets.configured,
      calendars: calendars.map(c => ({ ...c, error: c.google_calendar_id ? c.error : '' })),
    }
  }

  async function client (org) {
    const settings = await settingsOf(org)
    if (!settings) {
      throw new HttpError(422, 'Erst den Schlüssel des Dienstkontos hochladen.')
    }
    const raw = secrets.decrypt(settings.credentials_enc, GOOGLE_PLACE(org))
    if (raw === null) {
      throw new HttpError(422, 'Der gespeicherte Schlüssel lässt sich nicht lesen (SETTINGS_KEY geändert?). Bitte neu hochladen.')
    }
    return { google: createGoogleCalendar(JSON.parse(raw)), email: settings.client_email }
  }

  app.get('/api/admin/google-calendar', async req => {
    const org = req.query.org
    await allowed(req, org)
    return view(org)
  })

  app.put('/api/admin/google-calendar', async req => {
    const org = req.body?.org
    await allowed(req, org)
    if (!secrets.configured) {
      throw new HttpError(503, 'Schlüssel können nicht gespeichert werden: SETTINGS_KEY fehlt auf dem Server.')
    }
    const { key, error } = parseServiceAccount(req.body?.key ?? '')
    if (error) {
      throw new HttpError(400, error)
    }
    const enc = secrets.encrypt(JSON.stringify(key), GOOGLE_PLACE(org))
    await db.asService(tx => tx`
      insert into public.google_calendar_settings (organization_id, credentials_enc, client_email, updated_at, updated_by)
      values (${org}, ${enc}, ${key.client_email}, now(), ${req.claims.sub})
      on conflict (organization_id) do update set credentials_enc = excluded.credentials_enc, client_email = excluded.client_email,
        updated_at = now(), updated_by = excluded.updated_by`)
    await db.logEvent(org, req.claims.sub, 'update', 'google_calendar', 'Google-Kalender: Dienstkonto', { client_email: key.client_email })
    req.log.info({ org, by: req.claims.sub }, 'google service account stored')
    sync.soon(org)
    return view(org)
  })

  app.delete('/api/admin/google-calendar', async req => {
    const org = req.query.org
    await allowed(req, org)
    await db.asService(tx => tx`delete from public.google_calendar_settings where organization_id = ${org}`)
    await db.logEvent(org, req.claims.sub, 'delete', 'google_calendar', 'Google-Kalender: Dienstkonto', {})
    return view(org)
  })

  app.post('/api/admin/google-calendar/check', async req => {
    const org = req.body?.org
    await allowed(req, org)
    const id = String(req.body?.google_calendar_id ?? '').trim()
    if (!GOOGLE_ID.test(id)) {
      throw new HttpError(400, 'Das ist keine Kalender-ID (z. B. abc123@group.calendar.google.com).')
    }
    const { google } = await client(org)
    return google.check(id)
  })

  app.post('/api/admin/google-calendar/sync', async req => {
    const org = req.body?.org
    await allowed(req, org)
    await client(org)
    const result = await syncOrganization({ db, secrets, org, appUrl, log: req.log })
    return { ...result, ...(await view(org)) }
  })

  app.post('/api/admin/google-calendar/import', async req => {
    const b = req.body ?? {}
    const org = b.org
    await allowed(req, org)
    await requirePermission(db, req.claims, org, 'events.write')
    const source = String(b.source ?? '').trim()
    if (!GOOGLE_ID.test(source)) {
      throw new HttpError(400, 'Das ist keine Kalender-ID (z. B. abc123@group.calendar.google.com).')
    }
    if (!DATE.test(b.from ?? '') || !DATE.test(b.to ?? '') || b.from > b.to) {
      throw new HttpError(400, 'Bitte einen Zeitraum angeben (von ≤ bis).')
    }
    const [target] = await db.asService(tx => tx`
      select id, name, google_calendar_id from public.calendars where id = ${b.calendar_id ?? null} and organization_id = ${org}`)
    if (!target) {
      throw new HttpError(400, 'Bitte den Kalender im SMS wählen.')
    }
    if (target.google_calendar_id === source) {
      throw new HttpError(400, 'Das ist der Google-Kalender, in den das SMS diesen Kalender kopiert. Wähle den alten Kalender.')
    }
    const { google, email } = await client(org)
    let items
    try {
      items = await google.list(source, { from: new Date(`${b.from}T00:00:00Z`), to: new Date(Date.parse(`${b.to}T00:00:00Z`) + 2 * 864e5) })
    } catch (error) {
      throw new HttpError(422, describe(error, source, email))
    }
    const rows = items.map(g => eventFromGoogle(g, { source })).filter(Boolean).filter(r => berlinDate(r.starts_at) >= b.from && berlinDate(r.starts_at) <= b.to)
    const known = new Set((await db.asService(tx => tx`
      select external_ref from public.events where organization_id = ${org} and external_ref = any (${rows.map(r => r.external_ref)})`)).map(r => r.external_ref))
    const fresh = rows.filter(r => !known.has(r.external_ref)).toSorted((x, y) => x.starts_at.localeCompare(y.starts_at))
    const skipped = items.length - rows.length
    if (!b.apply) {
      return { found: items.length, new: fresh.length, existing: rows.length - fresh.length, skipped, sample: fresh.slice(0, 8).map(r => ({ title: r.title, starts_at: r.starts_at, all_day: r.all_day })) }
    }
    let created = 0
    // as the user: the database checks the right to write events; in chunks, so a large calendar does not become one huge statement
    for (let i = 0; i < fresh.length; i += 200) {
      const chunk = fresh.slice(i, i + 200).map(r => ({ ...r, organization_id: org, calendar_id: target.id }))
      const inserted = await db.asUser(req.claims, tx => tx`
        insert into public.events ${tx(chunk, 'organization_id', 'calendar_id', 'external_ref', 'title', 'description', 'location', 'starts_at', 'ends_at', 'all_day')}
        on conflict (organization_id, external_ref) do nothing returning id`)
      created += inserted.length
    }
    await db.logEvent(org, req.claims.sub, 'import', 'events', `Google-Kalender übernommen: ${created} Termine nach „${target.name}“`,
      { source, created, existing: rows.length - fresh.length, skipped, from: b.from, to: b.to })
    req.log.info({ org, by: req.claims.sub, created }, 'google calendar imported')
    return { created, existing: rows.length - fresh.length, skipped }
  })
}
