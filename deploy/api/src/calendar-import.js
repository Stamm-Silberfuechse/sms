// Taking over the events of Google calendars used before the SMS (#58): read through the service account (the calendar is shared with it),
// series come as single events (singleEvents), each becomes an event in the chosen SMS calendar. external_ref "gcal:<calendar>:<event>"
// makes a second run skip what is there already. Copies the SMS wrote itself (extendedProperties sms_event) are never taken back.
import { createHash } from 'node:crypto'
import { plainText } from './calendar-sync.js'

const ZONE = 'Europe/Berlin'

/** how far Berlin is ahead of UTC at an instant, in ms */
function berlinOffset (instant) {
  const parts = new Intl.DateTimeFormat('en', {
    timeZone: ZONE, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit',
  }).formatToParts(new Date(instant))
  const n = type => Number(parts.find(p => p.type === type).value)
  return Date.UTC(n('year'), n('month') - 1, n('day'), n('hour'), n('minute'), n('second')) - Math.floor(instant / 1000) * 1000
}

/** midnight in Berlin at the start of a date (yyyy-mm-dd), as ISO */
export function berlinMidnight (date) {
  const [y, m, d] = date.split('-').map(Number)
  const utc = Date.UTC(y, m - 1, d)
  let t = utc - berlinOffset(utc)
  // around a change of summer time the first guess can be an hour off
  t = utc - berlinOffset(t)
  return new Date(t).toISOString()
}

export const importRef = (source, id) => `gcal:${createHash('sha256').update(source).digest('hex').slice(0, 8)}:${id}`.slice(0, 200)

/** the SMS event of a Google event, or null for what is not taken over (cancelled, our own copies, no start) */
export function eventFromGoogle (g, { source }) {
  if (!g || g.status === 'cancelled' || g.extendedProperties?.private?.sms_event || !g.start) {
    return null
  }
  const allDay = Boolean(g.start.date)
  let startsAt, endsAt
  if (allDay) {
    startsAt = berlinMidnight(g.start.date)
    // Google's end date is the day after the last day, like the SMS stores it
    endsAt = g.end?.date && g.end.date > g.start.date ? berlinMidnight(g.end.date) : null
  } else {
    if (!g.start.dateTime) {
      return null
    }
    startsAt = new Date(g.start.dateTime).toISOString()
    const end = g.end?.dateTime ? new Date(g.end.dateTime) : null
    endsAt = end && end > new Date(startsAt) ? end.toISOString() : null
  }
  return {
    external_ref: importRef(source, g.id),
    title: String(g.summary ?? '').trim().slice(0, 300) || '(ohne Titel)',
    description: plainText(g.description ?? '').slice(0, 20_000),
    location: String(g.location ?? '').trim().slice(0, 500),
    starts_at: startsAt,
    ends_at: endsAt,
    all_day: allDay,
  }
}
