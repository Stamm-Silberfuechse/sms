// Fahrtenmappe (#284): the data of an event's participants for its direct leaders, to take offline. The database decides who
// and when (app.offline_bundle: direct leaders of the event's groups, from the day before to the day after) and notes the
// download; here the sealed parts (health section, diet/allergies/answers of the registration) are opened with DATA_KEY and the
// small avatar copies are put in as data URLs. The app encrypts the whole answer on the device with a key from the passkey
// (WebAuthn PRF), which never reaches the server. Every download is logged like other reads of sensitive data.
//   POST /api/offline/events/:id/bundle      {device}   -> the bundle
//   GET  /api/offline/events/:id/incidents              -> the event's incidents (#285), opened
//   POST /api/offline/events/:id/incidents   {id, person_id?, registration_id?, person_name, occurred_at, text}   note one
import { HttpError } from '../errors.js'
import { createMfa } from '../mfa.js'
import { variantName } from '../thumbs.js'
import { context, openObject, personRow } from '../vault.js'
import { openRegistration } from './sensitive.js'

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const MAX_PHOTO = 200 * 1024

/** one device label: what the app says it runs on, without anything else */
export const deviceLabel = value => String(value ?? '').replaceAll(/[^\p{L}\p{N} .,·()/_-]/gu, '').trim().slice(0, 120)

/** the text of an incident; null when it cannot be opened (another DATA_KEY) */
export function openIncident (vault, org, note, id) {
  try {
    return vault.open(note, context(org, 'health', 'incident', `incident:${id}`))
  } catch {
    return null
  }
}

/** opens the sealed parts of a bundle; values that cannot be opened (another DATA_KEY) come out empty, counted */
export function openBundle (vault, bundle) {
  const org = bundle.organization_id
  let unreadable = 0
  const participants = bundle.participants.map(p => {
    const health = openObject(vault, p.health ?? {}, { org, section: 'health', row: personRow(p.person_id) })
    unreadable += health.unreadable.length
    const registration = p.registration
      ? { id: p.registration.id, ...openRegistration(vault, { ...p.registration, organization_id: org }) }
      : null
    return { ...p, health: health.values, registration }
  })
  const incidents = (bundle.incidents ?? []).map(({ note, ...i }) => ({ ...i, text: openIncident(vault, org, note, i.id) }))
  return { bundle: { ...bundle, participants, incidents }, unreadable }
}

export default async function offline (app, { db, vault, storageUrl, serviceKey, mfa = createMfa({ required: false }) }) {
  const headers = { authorization: `Bearer ${serviceKey}`, apikey: serviceKey }

  /** the 128 px copy of an avatar as a data URL; none when there is no copy (the original is not sent: too large) */
  async function photo (path) {
    if (!path) {
      return null
    }
    try {
      const res = await fetch(`${storageUrl}/object/avatars/${encodeURI(variantName(path, '-sm'))}`, { headers })
      if (!res.ok) {
        return null
      }
      const bytes = Buffer.from(await res.arrayBuffer())
      return bytes.length > MAX_PHOTO ? null : `data:image/jpeg;base64,${bytes.toString('base64')}`
    } catch {
      return null
    }
  }

  function needVault () {
    if (!vault.configured) {
      throw new HttpError(503, 'Der Schlüssel für vertrauliche Daten fehlt auf dem Server (DATA_KEY).')
    }
  }

  // the participants' health data and the incidents: only after a sign-in with a second factor (#117); noting an incident stays open
  app.post('/api/offline/events/:id/bundle', async req => {
    needVault()
    mfa.need(req.claims)
    if (!UUID.test(req.params.id)) {
      throw new HttpError(400, 'Ungültige Anfrage.')
    }
    let sealed
    try {
      [{ bundle: sealed }] = await db.asUser(req.claims, tx => tx`
        select app.offline_bundle(${req.params.id}::uuid, ${deviceLabel(req.body?.device)}) as bundle`)
    } catch (error) {
      if (error.code === 'P0001') {
        throw new HttpError(409, error.message)
      }
      throw error
    }
    const { bundle, unreadable } = openBundle(vault, sealed)
    for (const p of bundle.participants) {
      p.photo = await photo(p.photo_path)
      delete p.photo_path
    }
    await db.logEvent(bundle.organization_id, req.claims.sub, 'offline.download', 'privacy',
      `Fahrtenmappe: ${bundle.event.title} (${bundle.participants.length} Personen)`,
      { purpose: 'Fahrtenmappe', persons: bundle.participants.length, device: deviceLabel(req.body?.device) },
      { event_id: bundle.event.id })
    if (unreadable > 0) {
      req.log.warn({ unreadable }, 'sensitive values that cannot be decrypted (DATA_KEY changed?)')
    }
    return bundle
  })

  // ---- Vorfälle (#285) ----

  /** the event's organization and title, when the user leads one of its groups directly (else 403) */
  async function ledEvent (claims, eventId) {
    const [row] = await db.asUser(claims, tx => tx`
      select e.organization_id, e.title, (public.offline_allowed(e.id) ->> 'allowed')::boolean as allowed
      from public.events e where e.id = ${eventId}::uuid`)
    if (!row?.allowed) {
      throw new HttpError(403, 'Vorfälle gibt es nur für die Leitung der Gruppen des Termins.')
    }
    return row
  }

  app.get('/api/offline/events/:id/incidents', async req => {
    mfa.need(req.claims)
    if (!UUID.test(req.params.id)) {
      throw new HttpError(400, 'Ungültige Anfrage.')
    }
    const event = await ledEvent(req.claims, req.params.id)
    const rows = await db.asUser(req.claims, tx => tx`
      select id, person_id, registration_id, person_name, occurred_at, note, created_at
      from public.event_incidents where event_id = ${req.params.id}::uuid order by occurred_at, created_at`)
    if (rows.length > 0) {
      await db.logEvent(event.organization_id, req.claims.sub, 'sensitive.read', 'privacy', `Vorfälle: ${event.title}`,
        { purpose: 'Vorfälle', incidents: rows.length }, { event_id: req.params.id })
    }
    return rows.map(({ note, ...r }) => ({ ...r, text: openIncident(vault, event.organization_id, note, r.id) }))
  })

  app.post('/api/offline/events/:id/incidents', async req => {
    needVault()
    const b = req.body ?? {}
    const text = String(b.text ?? '').trim()
    const occurred = Date.parse(b.occurred_at ?? '')
    if (!UUID.test(req.params.id) || !UUID.test(b.id ?? '') || !text || text.length > 4000 || Number.isNaN(occurred)
      || (b.person_id && !UUID.test(b.person_id)) || (b.registration_id && !UUID.test(b.registration_id))) {
      throw new HttpError(400, 'Ungültige Anfrage.')
    }
    const event = await ledEvent(req.claims, req.params.id)
    const org = event.organization_id
    // written as the backend (logins may not write the table), on behalf of the user; a second send of the same id changes nothing
    const [saved] = await db.asService(tx => tx`
      insert into public.event_incidents (id, organization_id, event_id, person_id, registration_id, person_name, occurred_at, note, created_by)
      select ${b.id}::uuid, ${org}::uuid, ${req.params.id}::uuid,
        (select p.id from public.persons p where p.id = ${b.person_id ?? null}::uuid and p.organization_id = ${org}::uuid),
        (select r.id from public.event_registrations r where r.id = ${b.registration_id ?? null}::uuid and r.event_id = ${req.params.id}::uuid),
        ${String(b.person_name ?? '').trim().slice(0, 200)}, ${new Date(occurred).toISOString()}::timestamptz,
        ${vault.seal(text, context(org, 'health', 'incident', `incident:${b.id}`))}, ${req.claims.sub}::uuid
      on conflict (id) do nothing
      returning id`, req.claims.sub)
    return { ok: true, created: Boolean(saved) }
  })
}
