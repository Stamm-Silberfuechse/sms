// Health and bank data, diet/allergies/answers of registrations: stored encrypted (vault.js), read and written only here.
// Rows are read as the user, so row-level security decides who sees what; there is deliberately no endpoint that
// decrypts a value it is handed. Every read that returns something is logged (Verwaltung → Protokoll). Others' data (not the own
// household's, app.can_act_for) only after a sign-in with a second factor (mfa.js, #117).
//   POST /api/sensitive/persons                 {org, ids?, sections?, purpose?}   health/bank of persons
//   PUT  /api/sensitive/persons/:id/:section    {data}                              save a section
//   DELETE /api/sensitive/persons/:id/health                                       erase the health section (consent withdrawn)
//   POST /api/sensitive/registrations           {event, purpose?}                  diet, allergies, answers
//   POST /api/sensitive/registrations/:id/to-member                                take over as a member (health re-encrypted)
//   POST /api/sensitive/exported                {org, purpose, rows, sections}      log an export with such columns
//   GET  /api/privacy/persons/:id/export        everything about a person (Art. 15), as far as the user may see it
//   GET  /api/privacy/me/export                 everything about the own login and the persons it acts for
//   GET  /api/privacy/status?org=               encryption status for Verwaltung → Datenschutz (org.admin)
import { HttpError, requirePermission } from '../errors.js'
import { createMfa, MfaRequired } from '../mfa.js'
import { context, openObject, personRow, registrationRow, sealObject } from '../vault.js'

const SECTIONS = ['health', 'bank']
const SECTION_NAMES = { health: 'Gesundheitsdaten', bank: 'Bankdaten' }
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const MAX_VALUE = 4000

const purposeOf = body => String(body?.purpose ?? '').trim().slice(0, 80)

/** whether a registration row holds anything encrypted (diet, allergies or answers): reading it is logged */
export function hasSensitive (r) {
  return Boolean(r.diet || r.allergies || (r.answers && typeof r.answers === 'object' && Object.keys(r.answers).length > 0))
}

/** diet, allergies and answers of registration rows (with their id: the values are bound to it), decrypted */
export function openRegistration (vault, r) {
  const row = registrationRow(r.id)
  const one = (field, section, key) => {
    if (!r[field]) {
      return ''
    }
    try {
      return vault.open(r[field], context(r.organization_id, section, key, row))
    } catch {
      return null
    }
  }
  return {
    diet: one('diet', 'health', 'diet'),
    allergies: one('allergies', 'health', 'allergies'),
    answers: openObject(vault, r.answers, { org: r.organization_id, section: 'answers', row }).values,
  }
}

/** seals what a public registration stores (id: the registration's id, made before the insert) */
export function sealRegistration (vault, org, id, p) {
  const row = registrationRow(id)
  return {
    diet: p.diet ? vault.seal(p.diet, context(org, 'health', 'diet', row)) : '',
    allergies: p.allergies ? vault.seal(p.allergies, context(org, 'health', 'allergies', row)) : '',
    answers: sealObject(vault, p.answers ?? {}, { org, section: 'answers', row }),
  }
}

/** a person_export() document with its encrypted parts opened (a signature as a PNG data URL) */
export function openExport (vault, doc) {
  if (!doc) {
    return doc
  }
  const org = doc.person.organization_id
  const signature = g => {
    try {
      return `data:image/png;base64,${vault.open(g.image, context(org, 'signature', g.submission_id))}`
    } catch {
      return null
    }
  }
  return {
    ...doc,
    details: Object.fromEntries(doc.details.map(d => [d.section, openObject(vault, d.data, { org, section: d.section, row: personRow(doc.person.id) }).values])),
    // the registration's id only opens its encrypted parts
    registrations: doc.registrations.map(({ id, ...r }) => ({ ...r, ...openRegistration(vault, { ...r, id, organization_id: org }) })),
    // the submission's id is only the key to the signature, not information about the person
    signatures: (doc.signatures ?? []).map(({ submission_id: submission, ...g }) => ({ ...g, image: signature({ ...g, submission_id: submission }) })),
  }
}

/** what Authentik stores about a login (Art. 15): null without a login or when Authentik can't be asked */
export async function authentikData (authentik, uuid) {
  if (!uuid || !authentik?.configured) {
    return null
  }
  const u = await authentik.userByUuid(uuid).catch(() => null)
  if (!u) {
    return null
  }
  return {
    username: u.username, name: u.name, email: u.email, active: u.is_active !== false, joined: u.date_joined ?? null,
    last_login: u.last_login ?? null, groups: (u.groups_obj ?? []).map(g => g.name).toSorted(),
  }
}

export default async function sensitive (app, { db, vault, authentik = null, mfa = createMfa({ required: false }) }) {
  function needVault () {
    if (!vault.configured) {
      throw new HttpError(503, 'Der Schlüssel für vertrauliche Daten fehlt auf dem Server (DATA_KEY).')
    }
  }

  app.get('/api/privacy/status', async req => {
    const org = req.query.org
    await requirePermission(db, req.claims, org, 'org.admin')
    const [counts] = await db.asService(tx => tx`
      select (select count(*)::int from public.person_details where organization_id = ${org}) as details,
             (select count(*)::int from public.event_registrations where organization_id = ${org}
                and (diet <> '' or allergies <> '' or answers <> '{}'::jsonb)) as registrations,
             (select count(*)::int from public.sepa_runs where organization_id = ${org}) as sepa_runs,
             (select count(*)::int from public.registration_signatures where organization_id = ${org}) as signatures,
             (select count(*)::int from public.person_files where organization_id = ${org}) as documents,
             (select count(*)::int from public.person_details where organization_id = ${org} and not app.is_sealed_object(data))
             + (select count(*)::int from public.event_registrations where organization_id = ${org}
                and not (app.is_sealed(diet) and app.is_sealed(allergies) and app.is_sealed_object(answers)))
             + (select count(*)::int from public.sepa_runs where organization_id = ${org} and not app.is_sealed(xml)) as clear,
             (select bool_and(convalidated) from pg_catalog.pg_constraint where conname = 'sealed') as enforced`)
    return { key: vault.configured ? vault.keyId : null, ...counts }
  })

  app.post('/api/sensitive/persons', async req => {
    needVault()
    const b = req.body ?? {}
    const ids = Array.isArray(b.ids) ? b.ids.filter(id => UUID.test(id)) : null
    const sections = (Array.isArray(b.sections) ? b.sections : SECTIONS).filter(s => SECTIONS.includes(s))
    if (!UUID.test(b.org ?? '') || sections.length === 0 || (ids && ids.length > 5000)) {
      throw new HttpError(400, 'Ungültige Anfrage.')
    }
    const rows = await db.asUser(req.claims, tx => tx`
      select d.person_id, d.section::text as section, d.data, p.first_name, p.last_name, app.can_act_for(d.person_id) as own
      from public.person_details d join public.persons p on p.id = d.person_id
      where d.organization_id = ${b.org} and d.section::text = any (${sections})
        and (${ids}::uuid[] is null or d.person_id = any (${ids}::uuid[]))`)
    // others' data only after a second factor (#117); the own household's stays open
    if (!mfa.ok(req.claims) && rows.some(r => !r.own && Object.keys(r.data ?? {}).length > 0)) {
      throw new MfaRequired()
    }
    const persons = {}
    let unreadable = 0
    for (const r of rows) {
      const opened = openObject(vault, r.data, { org: b.org, section: r.section, row: personRow(r.person_id) })
      unreadable += opened.unreadable.length
      persons[r.person_id] ??= {}
      persons[r.person_id][r.section] = opened.values
    }
    const read = rows.filter(r => Object.keys(r.data ?? {}).length > 0)
    if (read.length > 0) {
      const people = new Set(read.map(r => r.person_id))
      const what = [...new Set(read.map(r => SECTION_NAMES[r.section]))].join(' und ')
      const single = people.size === 1 ? read[0] : null
      await db.logEvent(b.org, req.claims.sub, 'sensitive.read', 'privacy',
        single ? `${what}: ${single.first_name} ${single.last_name}` : `${what} von ${people.size} Personen`,
        { purpose: purposeOf(b), persons: people.size }, single ? { person_id: single.person_id } : {})
    }
    if (unreadable > 0) {
      req.log.warn({ unreadable }, 'sensitive values that cannot be decrypted (DATA_KEY changed?)')
    }
    return { persons, unreadable }
  })

  app.put('/api/sensitive/persons/:id/:section', async req => {
    needVault()
    const { id, section } = req.params
    const values = req.body?.data
    if (!UUID.test(id) || !SECTIONS.includes(section) || !values || typeof values !== 'object' || Array.isArray(values)) {
      throw new HttpError(400, 'Ungültige Anfrage.')
    }
    if (Object.values(values).some(v => JSON.stringify(v ?? '').length > MAX_VALUE)) {
      throw new HttpError(400, 'Ein Eintrag ist zu lang.')
    }
    return db.asUser(req.claims, async tx => {
      const [person] = await tx`select organization_id from public.persons where id = ${id}`
      if (!person) {
        throw new HttpError(404, 'Diese Person gibt es nicht.')
      }
      const [{ own }] = await tx`select app.can_act_for(${id}::uuid) as own`
      if (!own) {
        mfa.need(req.claims)
      }
      const org = person.organization_id
      const fields = new Set((await tx`select key from public.field_definitions
        where organization_id = ${org} and section = ${section}::public.field_section and active`).map(f => f.key))
      const [current] = await tx`select data from public.person_details where person_id = ${id} and section = ${section}::public.field_section`
      const previous = current?.data ?? {}
      // only configured fields; values of fields no longer configured stay as they are
      const known = Object.fromEntries(Object.entries(values).filter(([k]) => fields.has(k)))
      const kept = Object.fromEntries(Object.entries(previous).filter(([k]) => !fields.has(k)))
      const data = { ...kept, ...sealObject(vault, known, { org, section, row: personRow(id), previous }) }
      const saved = await tx`
        insert into public.person_details (organization_id, person_id, section, data)
        values (${org}, ${id}, ${section}::public.field_section, ${tx.json(data)})
        on conflict (person_id, section) do update set data = excluded.data
        returning person_id`
      if (saved.length === 0) {
        throw new HttpError(403, 'Dafür fehlt dir die Berechtigung.')
      }
      return { ok: true, data: openObject(vault, data, { org, section, row: personRow(id) }).values }
    })
  })

  // consent withdrawn (Art. 7 (3), 17 (1) b DSGVO): the whole health section goes, values of fields no longer configured
  // included; emergency contacts stay (own legal basis). One named entry in the log instead of a row change.
  app.delete('/api/sensitive/persons/:id/health', async req => {
    const { id } = req.params
    if (!UUID.test(id)) {
      throw new HttpError(400, 'Ungültige Anfrage.')
    }
    const person = await db.asUser(req.claims, async tx => {
      const [p] = await tx`select organization_id, first_name || ' ' || last_name as name, app.can_act_for(id) as own,
          app.can_section(organization_id, id, 'health') and (app.can_act_for(id) or app.can(organization_id, 'health.write')) as allowed
        from public.persons where id = ${id}`
      return p
    })
    if (!person) {
      throw new HttpError(404, 'Diese Person gibt es nicht.')
    }
    if (!person.allowed) {
      throw new HttpError(403, 'Dafür fehlt dir die Berechtigung.')
    }
    if (!person.own) {
      mfa.need(req.claims)
    }
    const gone = await db.asService(async tx => {
      await tx`select set_config('app.skip_activity', 'on', true)`
      const rows = await tx`delete from public.person_details where person_id = ${id} and section = 'health' returning data`
      const fields = rows.length > 0 && rows[0].data && typeof rows[0].data === 'object' ? Object.keys(rows[0].data).length : 0
      if (rows.length > 0) {
        await tx`select set_config('app.skip_activity', '', true)`
        await tx`select app.log_event(${person.organization_id}, ${req.claims.sub}, 'sensitive.erase', 'person_details', ${person.name},
          ${tx.json({ fields })}, ${tx.json({ person_id: id })})`
      }
      return rows.length > 0
    }, req.claims.sub)
    req.log.info({ person: id, erased: gone }, 'health data erased')
    return { ok: true, erased: gone }
  })

  app.post('/api/sensitive/registrations', async req => {
    needVault()
    const b = req.body ?? {}
    if (!UUID.test(b.event ?? '')) {
      throw new HttpError(400, 'Ungültige Anfrage.')
    }
    const rows = await db.asUser(req.claims, tx => tx`
      select r.id, r.organization_id, r.diet, r.allergies, r.answers, e.title,
             (r.person_id is not null and app.can_act_for(r.person_id)) as own
      from public.event_registrations r join public.events e on e.id = r.event_id
      where r.event_id = ${b.event}`)
    if (!mfa.ok(req.claims) && rows.some(r => !r.own && hasSensitive(r))) {
      throw new MfaRequired()
    }
    const registrations = Object.fromEntries(rows.map(r => [r.id, openRegistration(vault, r)]))
    // every read of the encrypted parts is logged (#14): diet and allergies, and the answers to the event's questions
    const read = rows.filter(r => hasSensitive(r))
    if (read.length > 0) {
      await db.logEvent(read[0].organization_id, req.claims.sub, 'sensitive.read', 'privacy',
        `Ernährung, Allergien und Antworten der Anmeldungen: ${read[0].title}`,
        { purpose: purposeOf(b), registrations: read.length }, { event_id: b.event })
    }
    return { registrations }
  })

  // take a registration over as a member (public.registration_to_member decides and checks persons.write); a new member gets the
  // registration's diet and allergies as health data, re-encrypted for the person (they are bound to the registration's row, #12)
  app.post('/api/sensitive/registrations/:id/to-member', async req => {
    if (!UUID.test(req.params.id ?? '')) {
      throw new HttpError(400, 'Ungültige Anfrage.')
    }
    const { person, fresh, r } = await db.asUser(req.claims, async tx => {
      let row
      try {
        [row] = await tx`select public.registration_to_member(${req.params.id}::uuid) as person`
      } catch (error) {
        if (error.code === '42501' || error.code === 'P0002') {
          throw new HttpError(error.code === '42501' ? 403 : 404, error.message)
        }
        throw error
      }
      const [p] = await tx`select created_at = now() as fresh from public.persons where id = ${row.person}`
      const [reg] = await tx`select id, organization_id, diet, allergies from public.event_registrations where id = ${req.params.id}`
      return { person: row.person, fresh: Boolean(p?.fresh), r: reg }
    })
    if (fresh && r && (r.diet || r.allergies) && vault.configured) {
      const opened = openRegistration(vault, { ...r, answers: {} })
      const values = { diet: opened.diet || '', allergies: opened.allergies || '' }
      const data = sealObject(vault, values, { org: r.organization_id, section: 'health', row: personRow(person) })
      if (Object.keys(data).length > 0) {
        await db.asService(tx => tx`
          insert into public.person_details (organization_id, person_id, section, data)
          values (${r.organization_id}, ${person}, 'health', ${tx.json(data)}) on conflict (person_id, section) do nothing`, req.claims.sub)
      }
    }
    return { person }
  })

  app.post('/api/sensitive/exported', async req => {
    const b = req.body ?? {}
    const sections = (Array.isArray(b.sections) ? b.sections : []).filter(s => SECTIONS.includes(s))
    if (!UUID.test(b.org ?? '') || sections.length === 0) {
      throw new HttpError(400, 'Ungültige Anfrage.')
    }
    // only who may read every section in the export (#14): health.read, bank.read
    const [{ allowed }] = await db.asUser(req.claims, tx => tx`
      select bool_and(app.can(${b.org}::uuid, s || '.read')) as allowed from unnest(${sections}::text[]) s`)
    if (!allowed) {
      throw new HttpError(403, 'Dafür fehlt dir die Berechtigung.')
    }
    await db.logEvent(b.org, req.claims.sub, 'sensitive.export', 'privacy',
      `Export mit ${sections.map(s => SECTION_NAMES[s]).join(' und ')}: ${purposeOf(b) || 'Liste'}`,
      { purpose: purposeOf(b), rows: Number(b.rows) || 0, format: String(b.format ?? '').slice(0, 10) })
    return { ok: true }
  })

  app.get('/api/privacy/persons/:id/export', async (req, reply) => {
    needVault()
    if (!UUID.test(req.params.id)) {
      throw new HttpError(400, 'Ungültige Anfrage.')
    }
    const doc = await db.asUser(req.claims, async tx => {
      const [{ allowed, own }] = await tx`select exists (select 1 from public.persons p
        where p.id = ${req.params.id} and (app.can(p.organization_id, 'persons.write') or app.can_act_for(p.id))) as allowed,
        app.can_act_for(${req.params.id}::uuid) as own`
      if (!allowed) {
        throw new HttpError(403, 'Eine Datenauskunft gibt es für die eigene Familie und für die Mitgliederverwaltung.')
      }
      if (!own) {
        mfa.need(req.claims)
      }
      return (await tx`select public.person_export(${req.params.id}::uuid) as doc`)[0].doc
    })
    const result = { ...openExport(vault, doc), authentik: await authentikData(authentik, doc.person.account_id) }
    await db.logEvent(doc.person.organization_id, req.claims.sub, 'privacy.export', 'privacy',
      `Datenauskunft: ${doc.person.first_name} ${doc.person.last_name}`, {}, { person_id: req.params.id })
    const slug = `${doc.person.first_name}-${doc.person.last_name}`.normalize('NFKD').replaceAll(/[^\w-]+/g, '').toLowerCase()
    reply.header('content-disposition', `attachment; filename="datenauskunft-${slug}.json"`)
    return { format: 'sms-datenauskunft/1', created_at: new Date().toISOString(), ...result }
  })

  app.get('/api/privacy/me/export', async (req, reply) => {
    needVault()
    const me = req.claims.sub
    const own = await db.asUser(req.claims, async tx => {
      const ids = (await tx`select id from public.persons p where app.can_act_for(p.id)`).map(row => row.id)
      const persons = []
      for (const id of ids) {
        persons.push((await tx`select public.person_export(${id}::uuid) as doc`)[0].doc)
      }
      return { persons }
    })
    const account = await db.asService(async tx => ({
      account: (await tx`select id, email, name, last_seen_at from public.accounts where id = ${me}`)[0] ?? null,
      preferences: await tx`select key, enabled, updated_at from public.account_preferences where account_id = ${me}`,
      devices: await tx`select user_agent, created_at, last_used_at from public.push_subscriptions where account_id = ${me}`,
      feed_subscriptions: await tx`select e.title, s.created_at from public.feed_subscriptions s
        join public.events e on e.id = s.event_id where s.account_id = ${me}`,
      posts: await tx`select e.title as event, p.body, p.created_at from public.event_posts p
        join public.events e on e.id = p.event_id where p.author_account = ${me}`,
      registrations_submitted: await tx`select e.title as event, s.contact_name, s.contact_email, s.contact_phone, s.comment,
        s.health_consent_at, s.created_at from public.registration_submissions s join public.events e on e.id = s.event_id
        where s.account_id = ${me}`,
      logins_log: await tx`select at, action, details from public.login_log where account_id = ${me} order by at`,
      activity: await tx`select at, action, area from public.activity_log where by = ${me} order by at`,
    }))
    // logged like any other data export, in every organization the exported persons belong to
    for (const org of new Set(own.persons.map(d => d.person.organization_id))) {
      await db.logEvent(org, me, 'privacy.export', 'privacy', 'Eigene Datenauskunft (Mein Konto)', { persons: own.persons.length })
    }
    reply.header('content-disposition', 'attachment; filename="meine-daten.json"')
    return {
      format: 'sms-datenauskunft/1',
      created_at: new Date().toISOString(),
      ...account,
      authentik: await authentikData(authentik, me),
      persons: own.persons.map(d => openExport(vault, d)),
    }
  })
}
