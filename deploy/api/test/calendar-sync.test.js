import assert from 'node:assert/strict'
import { generateKeyPairSync } from 'node:crypto'
import { test } from 'node:test'
import { berlinDate, googleEvent, hashOf, plainText, plan } from '../src/calendar-sync.js'
import { createGoogleCalendar, parseServiceAccount } from '../src/gcal.js'

const opts = { appUrl: 'https://sms.example', org: 'o1' }
const base = {
  id: 'e1', calendar_id: 'c1', google_calendar_id: 'cal@group.calendar.google.com', google_details: true, title: 'Gruppenstunde',
  description: '<p>Treffen am <b>Heim</b></p><ul><li>Taschenlampe</li></ul>', location: 'Pfadiheim', starts_at: '2026-07-03T16:00:00Z',
  ends_at: '2026-07-03T17:30:00Z', all_day: false, end_time_unspecified: false, show_in_calendar: true, registration: false,
  registration_slug: null, registration_state: 'auto', groups: ['Meute'],
}

test('a timed event goes with its time in Berlin, place, description, groups and a link (#8)', () => {
  const e = googleEvent(base, opts)
  assert.deepEqual(e.start, { dateTime: '2026-07-03T16:00:00.000Z', timeZone: 'Europe/Berlin' })
  assert.equal(e.end.dateTime, '2026-07-03T17:30:00.000Z')
  assert.equal(e.location, 'Pfadiheim')
  assert.equal(e.description, 'Treffen am Heim\n• Taschenlampe\n\nGruppen: Meute\n\nIm SMS: https://sms.example/termine/e1')
  assert.deepEqual(e.extendedProperties.private, { sms_event: 'e1', sms_org: 'o1' })
})

test('all-day events end on the day after their last day, in Berlin', () => {
  // 22:00 UTC on the 1st is already the 2nd in Berlin (summer time)
  const e = googleEvent({ ...base, all_day: true, starts_at: '2026-08-01T22:00:00Z', ends_at: '2026-08-05T21:59:00Z' }, opts)
  assert.deepEqual(e.start, { date: '2026-08-02' })
  assert.deepEqual(e.end, { date: '2026-08-06' })
  assert.equal(berlinDate('2026-12-31T23:30:00Z'), '2027-01-01')
})

test('without an end (or open end) the copy lasts an hour', () => {
  assert.equal(googleEvent({ ...base, ends_at: null }, opts).end.dateTime, '2026-07-03T17:00:00.000Z')
  assert.equal(googleEvent({ ...base, end_time_unspecified: true }, opts).end.dateTime, '2026-07-03T17:00:00.000Z')
})

test('a calendar without details sends only title and time; an open registration adds its link', () => {
  const bare = googleEvent({ ...base, google_details: false }, opts)
  assert.equal(bare.description, '')
  assert.equal(bare.location, '')
  const open = googleEvent({ ...base, registration: true, registration_slug: 'abc' }, opts)
  assert.match(open.description, /Anmeldung: https:\/\/sms\.example\/anmeldung\/abc/)
  assert.doesNotMatch(googleEvent({ ...base, registration: true, registration_slug: 'abc', registration_state: 'closed' }, opts).description, /Anmeldung/)
  assert.equal(plainText('a&amp;b<br>c'), 'a&b\nc')
})

test('a run inserts new, updates changed, moves, and removes what is gone or hidden', () => {
  const now = Date.parse('2026-07-01T00:00:00Z')
  const same = googleEvent(base, opts)
  const links = [
    { event_id: 'e1', google_calendar_id: base.google_calendar_id, google_event_id: 'g1', hash: hashOf(same) },
    { event_id: 'e2', google_calendar_id: base.google_calendar_id, google_event_id: 'g2', hash: 'old' },
    { event_id: 'e3', google_calendar_id: 'other@group.calendar.google.com', google_event_id: 'g3', hash: 'x' },
    { event_id: 'e4', google_calendar_id: base.google_calendar_id, google_event_id: 'g4', hash: 'x' },
    { event_id: 'gone', google_calendar_id: base.google_calendar_id, google_event_id: 'g5', hash: 'x' },
  ]
  const rows = [
    base,
    { ...base, id: 'e2', title: 'Neu' },
    { ...base, id: 'e3' },
    { ...base, id: 'e4', show_in_calendar: false },
    { ...base, id: 'e5' },
    // long past and never copied: left alone
    { ...base, id: 'e6', starts_at: '2026-01-01T10:00:00Z', ends_at: '2026-01-01T11:00:00Z' },
    // not in a linked calendar
    { ...base, id: 'e7', google_calendar_id: null },
  ]
  const ops = plan(rows, links, { ...opts, now }).map(o => `${o.op}:${o.id ?? o.link.event_id}`)
  assert.deepEqual(ops.toSorted(), ['insert:e5', 'move:e3', 'remove:e4', 'remove:gone', 'update:e2'])
})

test('the client signs in as the service account and writes into the calendar', async () => {
  const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 })
  const pem = privateKey.export({ type: 'pkcs8', format: 'pem' })
  const parsed = parseServiceAccount(JSON.stringify({ type: 'service_account', client_email: 'sync@p.iam.gserviceaccount.com', private_key: pem }))
  assert.equal(parsed.key.client_email, 'sync@p.iam.gserviceaccount.com')
  assert.match(parseServiceAccount('{"type":"user"}').error, /Dienstkontos/)
  assert.match(parseServiceAccount('nope').error, /JSON/)

  const calls = []
  const fetchImpl = async (url, init) => {
    calls.push({ url, method: init.method, auth: init.headers?.authorization, body: init.body })
    if (url.includes('token')) {
      const assertion = new URLSearchParams(init.body.toString()).get('assertion')
      const claims = JSON.parse(Buffer.from(assertion.split('.', 2)[1], 'base64url').toString())
      assert.equal(claims.iss, 'sync@p.iam.gserviceaccount.com')
      assert.equal(claims.scope, 'https://www.googleapis.com/auth/calendar.events')
      return Response.json({ access_token: 't0k', expires_in: 3600 }, { status: 200 })
    }
    if (init.method === 'DELETE') {
      return Response.json({ error: { message: 'gone' } }, { status: 410 })
    }
    if (url.includes('nope%40')) {
      return Response.json({ error: { message: 'Not Found' } }, { status: 404 })
    }
    return Response.json({ id: 'g9', summary: 'Stamm' }, { status: 200 })
  }
  const google = createGoogleCalendar(parsed.key, { fetchImpl })
  assert.equal((await google.insert('cal@group.calendar.google.com', { summary: 'x' })).id, 'g9')
  await google.remove('cal@group.calendar.google.com', 'g9')
  const check = await google.check('nope@group.calendar.google.com')
  assert.equal(check.ok, false)
  assert.match(check.error, /geteilt/)
  // one token for all calls
  assert.equal(calls.filter(c => c.url.includes('token')).length, 1)
  assert.ok(calls.filter(c => !c.url.includes('token')).every(c => c.auth === 'Bearer t0k'))
  assert.ok(calls.some(c => c.method === 'POST' && c.url.endsWith('/calendars/cal%40group.calendar.google.com/events')))
})
