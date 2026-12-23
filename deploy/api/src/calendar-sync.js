// One-way copy of the calendars into Google Calendar (#8). The SMS is the source: every run makes each linked Google calendar show the
// events of its SMS calendar (insert, update, delete, move to another calendar); what was changed in Google is overwritten.
// What goes there: title, time, and unless the calendar says otherwise place, description, groups and a link to the event. No
// participants, no registrations, nothing about persons.
// Runs: a few seconds after a change (pg_notify 'sms_calendar_sync' from the triggers of migration 0104) and every 15 minutes.
import { createHash } from 'node:crypto'
import { createGoogleCalendar, describe } from './gcal.js'

export const GOOGLE_PLACE = org => `google-calendar|${org}`
const ZONE = 'Europe/Berlin'
const DAY = 24 * 3600 * 1000
// events that ended longer ago than this are left as they are in Google (the past does not change, and the runs stay small)
const PAST_DAYS = 60

/** the date (yyyy-mm-dd) of an instant in Berlin */
export function berlinDate (instant) {
  // from the parts, so it does not depend on how a locale writes dates
  const parts = new Intl.DateTimeFormat('en', { timeZone: ZONE, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date(instant))
  const part = type => parts.find(p => p.type === type).value
  return `${part('year')}-${part('month')}-${part('day')}`
}

const nextDay = date => new Date(Date.parse(`${date}T12:00:00Z`) + DAY).toISOString().slice(0, 10)

/** HTML of a description as plain text (Google shows little HTML, and the copy should not depend on it) */
export function plainText (html) {
  return String(html ?? '')
    .replaceAll(/<br\s*\/?>/gi, '\n')
    .replaceAll(/<\/(?:p|div|li|h[1-6])>/gi, '\n')
    .replaceAll(/<li[^>]*>/gi, '• ')
    .replaceAll(/<[^>]+>/g, '')
    .replaceAll('&nbsp;', ' ')
    .replaceAll('&amp;', '&')
    .replaceAll('&lt;', '<')
    .replaceAll('&gt;', '>')
    .replaceAll('&quot;', '"')
    .replaceAll('&#39;', '\'')
    .replaceAll(/\n{3,}/g, '\n\n')
    .trim()
}

/** the Google event of an SMS event (row of the query in syncOrganization) */
export function googleEvent (e, { appUrl, org }) {
  let start, end
  if (e.all_day) {
    const first = berlinDate(e.starts_at)
    const last = e.ends_at ? berlinDate(e.ends_at) : first
    // Google's end date is the day after
    start = { date: first }
    end = { date: nextDay([first, last].toSorted().at(-1)) }
  } else {
    const from = new Date(e.starts_at)
    // without an end (or "open end") Google still needs one: an hour
    const to = e.ends_at && !e.end_time_unspecified ? new Date(e.ends_at) : new Date(from.valueOf() + 3600 * 1000)
    start = { dateTime: from.toISOString(), timeZone: ZONE }
    end = { dateTime: (to < from ? from : to).toISOString(), timeZone: ZONE }
  }
  const event = {
    summary: e.title,
    start,
    end,
    // ours: the run finds them again, and nobody gets invited or reminded by the copy
    extendedProperties: { private: { sms_event: e.id, sms_org: org } },
    reminders: { useDefault: false },
    transparency: 'opaque',
    location: '',
    description: '',
  }
  if (e.google_details) {
    const lines = []
    const text = plainText(e.description)
    if (text) {
      lines.push(text)
    }
    if (e.groups?.length > 0) {
      lines.push(`Gruppen: ${e.groups.join(', ')}`)
    }
    if (e.registration && e.registration_slug && e.registration_state !== 'closed') {
      lines.push(`Anmeldung: ${appUrl}/anmeldung/${e.registration_slug}`)
    }
    lines.push(`Im SMS: ${appUrl}/termine/${e.id}`)
    event.description = lines.join('\n\n')
    event.location = e.location ?? ''
  }
  return event
}

export const hashOf = event => createHash('sha256').update(JSON.stringify(event)).digest('base64url').slice(0, 32)

/**
 * What a run does, from the events that should be in Google and the links of earlier runs:
 * insert (new), update (changed, or the hash differs), move (other Google calendar: delete there, insert here), remove (gone, hidden,
 * calendar unlinked). Events that ended long ago are neither touched nor removed.
 */
export function plan (rows, links, { appUrl, org, now = Date.now() }) {
  const byEvent = new Map(links.map(l => [l.event_id, l]))
  const seen = new Set()
  const ops = []
  const cutoff = now - PAST_DAYS * DAY
  for (const r of rows) {
    seen.add(r.id)
    const link = byEvent.get(r.id)
    const old = new Date(r.ends_at ?? r.starts_at).valueOf() < cutoff
    const wanted = r.google_calendar_id && r.show_in_calendar
    if (!wanted) {
      if (link) {
        ops.push({ op: 'remove', link })
      }
      continue
    }
    if (old && (!link || link.google_calendar_id === r.google_calendar_id)) {
      continue
    }
    const event = googleEvent(r, { appUrl, org })
    const hash = hashOf(event)
    if (!link) {
      ops.push({ op: 'insert', id: r.id, calendar: r.google_calendar_id, calendarId: r.calendar_id, event, hash })
    } else if (link.google_calendar_id === r.google_calendar_id) {
      if (link.hash !== hash) {
        ops.push({ op: 'update', id: r.id, calendar: r.google_calendar_id, calendarId: r.calendar_id, link, event, hash })
      }
    } else {
      ops.push({ op: 'move', id: r.id, calendar: r.google_calendar_id, calendarId: r.calendar_id, link, event, hash })
    }
  }
  for (const link of links) {
    if (!seen.has(link.event_id)) {
      ops.push({ op: 'remove', link })
    }
  }
  return ops
}

/** one run for an organization; returns { done, errors } or null without a service account */
export async function syncOrganization ({ db, secrets, org, appUrl, log, google = null, now = Date.now() }) {
  const [settings] = await db.asService(tx => tx`select * from public.google_calendar_settings where organization_id = ${org}`)
  const calendars = await db.asService(tx => tx`
    select id, google_calendar_id from public.calendars where organization_id = ${org} and google_calendar_id is not null`)
  const links = await db.asService(tx => tx`select * from public.google_calendar_links where organization_id = ${org}`)
  if (!settings) {
    return null
  }
  let client = google
  if (!client) {
    const raw = secrets.decrypt(settings.credentials_enc, GOOGLE_PLACE(org))
    if (raw === null) {
      await setStatus(db, org, calendars, 'Der gespeicherte Schlüssel lässt sich nicht lesen (SETTINGS_KEY geändert?). Bitte neu hochladen.')
      return { done: 0, errors: calendars.length }
    }
    client = createGoogleCalendar(JSON.parse(raw))
  }
  const rows = await db.asService(tx => tx`
    select e.id, e.calendar_id, c.google_calendar_id, c.google_details, e.title, e.description, e.location, e.starts_at, e.ends_at,
           e.all_day, e.end_time_unspecified, e.show_in_calendar, e.registration, e.registration_slug, e.registration_state,
           coalesce(array(select g.name from public.event_groups eg join public.groups g on g.id = eg.group_id
                          where eg.event_id = e.id order by g.name), '{}') as groups
    from public.events e left join public.calendars c on c.id = e.calendar_id
    where e.organization_id = ${org}`)

  const failed = new Map()
  const counts = new Map(calendars.map(c => [c.id, 0]))
  let done = 0
  for (const o of plan(rows, links, { appUrl, org, now })) {
    try {
      if (o.op === 'remove') {
        await client.remove(o.link.google_calendar_id, o.link.google_event_id)
        await db.asService(tx => tx`delete from public.google_calendar_links where event_id = ${o.link.event_id}`)
      } else {
        let googleId
        if (o.op === 'update') {
          try {
            googleId = (await client.update(o.calendar, o.link.google_event_id, o.event)).id
          } catch (error) {
            // deleted in Google: put it back
            if (error.status !== 404 && error.status !== 410) {
              throw error
            }
            googleId = (await client.insert(o.calendar, o.event)).id
          }
        } else {
          if (o.op === 'move') {
            await client.remove(o.link.google_calendar_id, o.link.google_event_id)
          }
          googleId = (await client.insert(o.calendar, o.event)).id
        }
        await db.asService(tx => tx`
          insert into public.google_calendar_links (event_id, organization_id, google_calendar_id, google_event_id, hash, synced_at)
          values (${o.id}, ${org}, ${o.calendar}, ${googleId}, ${o.hash}, now())
          on conflict (event_id) do update set google_calendar_id = excluded.google_calendar_id, google_event_id = excluded.google_event_id,
            hash = excluded.hash, synced_at = now()`)
      }
      done++
    } catch (error) {
      const cal = o.calendarId ?? calendars.find(c => c.google_calendar_id === o.link?.google_calendar_id)?.id
      if (cal && !failed.has(cal)) {
        failed.set(cal, describe(error, o.calendar ?? o.link.google_calendar_id, settings.client_email))
      }
      log?.warn({ org, op: o.op, err: error.message }, 'google calendar sync step failed')
    }
  }
  for (const r of rows) {
    if (r.google_calendar_id && counts.has(r.calendar_id) && r.show_in_calendar) {
      counts.set(r.calendar_id, counts.get(r.calendar_id) + 1)
    }
  }
  for (const c of calendars) {
    await db.asService(tx => tx`
      insert into public.google_calendar_status (calendar_id, organization_id, synced_at, events, error)
      values (${c.id}, ${org}, now(), ${counts.get(c.id) ?? 0}, ${failed.get(c.id) ?? ''})
      on conflict (calendar_id) do update set synced_at = now(), events = excluded.events, error = excluded.error`)
  }
  return { done, errors: failed.size }
}

async function setStatus (db, org, calendars, error) {
  for (const c of calendars) {
    await db.asService(tx => tx`
      insert into public.google_calendar_status (calendar_id, organization_id, synced_at, error) values (${c.id}, ${org}, now(), ${error})
      on conflict (calendar_id) do update set synced_at = now(), error = excluded.error`)
  }
}

/**
 * Runs after changes (debounced per organization) and every 15 minutes for every organization with a service account; one run per
 * organization at a time.
 */
export function createCalendarSync ({ db, secrets, appUrl, log, delayMs = 5000 }) {
  const timers = new Map()
  const running = new Map()

  async function run (org) {
    if (running.has(org)) {
      running.set(org, true)
      return
    }
    running.set(org, false)
    try {
      const result = await syncOrganization({ db, secrets, org, appUrl, log })
      if (result?.done) {
        log.info({ org, ...result }, 'google calendar synced')
      }
    } catch (error) {
      log.error({ org, err: error.message }, 'google calendar sync failed')
    } finally {
      const again = running.get(org)
      running.delete(org)
      if (again) {
        soon(org)
      }
    }
  }

  function soon (org) {
    clearTimeout(timers.get(org))
    timers.set(org, setTimeout(() => {
      timers.delete(org)
      void run(org)
    }, delayMs))
  }

  async function all () {
    const orgs = await db.asService(tx => tx`select organization_id from public.google_calendar_settings`)
    for (const { organization_id: org } of orgs) {
      await run(org)
    }
  }

  return {
    soon,
    run,
    async start () {
      await db.sql.listen('sms_calendar_sync', org => {
        if (/^[0-9a-f-]{36}$/.test(org)) {
          soon(org)
        }
      })
      setTimeout(() => all().catch(error => log.error({ err: error.message }, 'google calendar sync failed')), 30_000).unref()
      setInterval(() => all().catch(error => log.error({ err: error.message }, 'google calendar sync failed')), 15 * 60 * 1000).unref()
    },
  }
}
