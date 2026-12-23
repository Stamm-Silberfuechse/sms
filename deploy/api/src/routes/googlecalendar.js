// Google Calendar copy (#8), for org.admin (Verwaltung → Organisation → Kalender):
//   GET    /api/admin/google-calendar?org=            the service account (address only) and per calendar the link and the last run
//   PUT    /api/admin/google-calendar                 { org, key }: store the service account key (JSON text), encrypted
//   DELETE /api/admin/google-calendar?org=            forget the key (the copies stay in Google, they are no longer updated)
//   POST   /api/admin/google-calendar/check           { org, google_calendar_id }: may the service account write there?
//   POST   /api/admin/google-calendar/sync            { org }: a run now
// The key never leaves sms-api again.
import { GOOGLE_PLACE, syncOrganization } from '../calendar-sync.js'
import { HttpError, requirePermission } from '../errors.js'
import { createGoogleCalendar, parseServiceAccount } from '../gcal.js'

const GOOGLE_ID = /^[\w.@#+-]{3,200}$/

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
}
