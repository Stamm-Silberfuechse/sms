// Registrations for events, through the event's public link (no login needed).
//   GET  /api/public/registrations/:slug   what the form needs: event, costs, deadline, places, fields
//   POST /api/public/registrations/:slug   register one or more participants
// Signed-in parents may also pick members they act for (person_id); the token is checked then.
import { randomUUID } from 'node:crypto'
import { HttpError } from '../errors.js'
import { textToHtml } from '../mail.js'
import { clientKey, createLimiter } from '../ratelimit.js'
import { closedReason, eventFields, formatEuro, validateSubmission } from '../registration.js'
import { checkSignature, CONSENT_VERSION } from '../signature.js'
import { createSigner } from '../signer.js'
import { renderMail } from '../templates.js'
import { context } from '../vault.js'
import { sealRegistration } from './sensitive.js'

const WINDOW = 10 * 60 * 1000
const MAX_POSTS = 10
// anonymous submissions for one event within the window, whatever their origin
const MAX_PER_EVENT = 60
// confirmation mails to one address within an hour
const MAX_MAILS_PER_ADDRESS = 3

export default async function registrations (app, { db, mailers, verify, vault, publicUrl, storageUrl, serviceKey }) {
  const sign = createSigner({ storageUrl, serviceKey, publicUrl })

  // a few submissions per client (IPv6: per /64), per event and per recipient address are plenty for a family (#249)
  const perClient = createLimiter({ windowMs: WINDOW })
  const perEvent = createLimiter({ windowMs: WINDOW })
  const perRecipient = createLimiter({ windowMs: 60 * 60 * 1000 })
  const TOO_MANY = 'Zu viele Anmeldungen in kurzer Zeit. Bitte versuch es später noch einmal.'
  function rateLimit (ip, slug) {
    if (!perClient.hit(clientKey(ip), MAX_POSTS) || !perEvent.hit(slug, MAX_PER_EVENT)) {
      throw new HttpError(429, TOO_MANY)
    }
  }

  /** Verwaltung → Organisation: is a signature asked for with every registration (default: yes) */
  const signatureRequired = org => org?.settings?.registration?.signature !== false

  async function load (tx, slug, lock = false) {
    const [event] = lock
      ? await tx`select * from public.events where registration_slug = ${slug} for update`
      : await tx`select * from public.events where registration_slug = ${slug}`
    if (!event) {
      throw new HttpError(404, 'Diese Anmeldung gibt es nicht.')
    }
    const [org] = await tx`select id, name, short_name, settings from public.organizations where id = ${event.organization_id}`
    const health = await tx`select key, label, type, options from public.field_definitions
      where organization_id = ${event.organization_id} and section = 'health' and active and key in ('diet', 'allergies')`
    return { event, org, health: Object.fromEntries(health.map(h => [h.key, h])) }
  }

  app.get('/api/public/registrations/:slug', async (req, reply) => {
    // a signed-in family: which of its members are invited (member of one of the event's groups or their subgroups) and not
    // registered yet; the page fills their forms in
    const claims = req.headers.authorization ? await verify(req.headers.authorization) : null
    const { event, org, health, coverPublic } = await db.asService(async tx => ({
      ...await load(tx, req.params.slug),
      // the cover is shown only when the consent rules allow it (apart from the gallery being published)
      coverPublic: (await tx`select app.cover_is_public(e.id) as ok from public.events e where e.registration_slug = ${req.params.slug}`)[0]?.ok === true,
    }))
    const cover = coverPublic && event.cover_path ? (await sign([event.cover_path]))[event.cover_path] : null
    const suggested = claims
      ? await db.asUser(claims, async tx => (await tx`select * from public.event_invited_family(${event.id}::uuid) as id`).map(r => r.id))
      : []
    reply.header('cache-control', 'no-store')
    return {
      suggested,
      cover: cover ? { url: cover, focus_y: event.cover_focus_y } : null,
      event: {
        title: event.title, starts_at: event.starts_at, ends_at: event.ends_at, all_day: event.all_day,
        location: event.location, description: event.description, info: event.registration_info,
        point: event.location_lat === null ? null : { lat: event.location_lat, lon: event.location_lon },
        fee: event.registration_fee === null ? null : Number(event.registration_fee),
        deadline: event.registration_deadline,
        closed: closedReason(event),
      },
      organization: {
        id: org.id, name: org.name, title: org.settings?.app_title ?? null, branding: org.settings?.branding ?? null,
        privacy_url: org.settings?.privacy?.policy_url || null, imprint_url: org.settings?.privacy?.imprint_url || null,
        signature: signatureRequired(org),
      },
      fields: eventFields(event.registration_fields),
      diet: health.diet ? { label: health.diet.label, options: health.diet.type === 'select' ? health.diet.options : [] } : null,
      allergies: health.allergies ? { label: health.allergies.label } : null,
    }
  })

  app.post('/api/public/registrations/:slug', { bodyLimit: 320 * 1024 }, async req => {
    // bots fill every field, people don't see this one
    if (req.body?.website) {
      throw new HttpError(400, 'Ungültige Anfrage.')
    }
    rateLimit(req.ip, req.params.slug)
    const claims = req.headers.authorization ? await verify(req.headers.authorization) : null
    // a registration needs a drawn signature, unless the organization switched that off; checked first (cheap for the
    // others, and nothing is stored without it)
    const [owner] = await db.asService(tx => tx`
      select o.settings from public.events e join public.organizations o on o.id = e.organization_id where e.registration_slug = ${req.params.slug}`)
    const signature = !owner || signatureRequired(owner) ? await checkSignature(req.body?.signature) : null

    const result = await db.asService(async tx => {
      const { event, org, health } = await load(tx, req.params.slug, true)
      const closed = closedReason(event)
      if (closed) {
        throw new HttpError(409, closed)
      }
      const data = validateSubmission(req.body, {
        fields: eventFields(event.registration_fields),
        dietOptions: health.diet?.type === 'select' ? health.diet.options : [],
      })

      // members picked by a signed-in parent: must be theirs, and in this organization
      const personIds = data.participants.map(p => p.person_id).filter(Boolean)
      if (personIds.length > 0) {
        if (!claims) {
          throw new HttpError(401, 'Bitte melde dich an, um Mitglieder aus deiner Familie anzumelden.')
        }
        const allowed = await db.asUser(claims, async utx => {
          const rows = await utx`select id from public.persons
            where id = any(${personIds}) and organization_id = ${event.organization_id} and app.can_act_for(id)`
          return new Set(rows.map(r => r.id))
        })
        if (personIds.some(id => !allowed.has(id))) {
          throw new HttpError(403, 'Diese Person darfst du nicht anmelden.')
        }
      }

      // nobody twice (cancelled registrations don't count)
      const existing = await tx`select person_id, lower(first_name || '|' || last_name || '|' || coalesce(birthday::text, 'null')) as key
        from public.event_registrations where event_id = ${event.id} and status <> 'cancelled'`
      for (const p of data.participants) {
        const key = `${p.first_name}|${p.last_name}|${p.birthday ?? 'null'}`.toLowerCase()
        if ((p.person_id && existing.some(e => e.person_id === p.person_id)) || existing.some(e => e.key === key)) {
          // no names: this must not tell strangers who is registered
          throw new HttpError(409, 'Mindestens eine der Personen ist schon angemeldet.')
        }
      }

      if (claims) {
        await tx`insert into public.accounts (id, email, name) values (${claims.sub}, ${claims.email ?? ''}, ${claims.name ?? ''})
          on conflict (id) do nothing`
      }
      // diet and allergies are health data: only with explicit consent (Art. 9 (2) a DSGVO), and only encrypted
      const consent = req.body?.health_consent === true
      const [submission] = await tx`insert into public.registration_submissions
        (organization_id, event_id, contact_name, contact_email, contact_phone, comment, account_id, health_consent_at)
        values (${event.organization_id}, ${event.id}, ${data.contact.name}, ${data.contact.email}, ${data.contact.phone},
                ${data.comment}, ${claims?.sub ?? null}, ${consent ? new Date() : null})
        returning id`
      if (signature) {
        await tx`insert into public.registration_signatures (submission_id, organization_id, image, signed_name, consent_version)
          values (${submission.id}, ${event.organization_id},
                  ${vault.seal(signature.toString('base64'), context(event.organization_id, 'signature', submission.id))},
                  ${data.contact.name}, ${CONSENT_VERSION})`
      }
      // the id is made here: the encrypted parts are bound to the registration's row (#12)
      const rows = await tx`insert into public.event_registrations ${tx(data.participants.map(p => {
        const id = randomUUID()
        return {
          id, organization_id: event.organization_id, event_id: event.id, submission_id: submission.id, person_id: p.person_id,
          first_name: p.first_name, last_name: p.last_name, birthday: p.birthday,
          ...sealRegistration(vault, event.organization_id, id, consent ? p : { ...p, diet: '', allergies: '' }),
          status: 'registered',
        }
      }))} returning first_name, last_name, status`
      return { event, org, data, rows }
    })

    const { event, org, data, rows } = result
    const fee = event.registration_fee === null ? null : Number(event.registration_fee)
    const registered = rows.filter(r => r.status === 'registered').length
    const mailSent = await confirm({ event, org, data, rows, fee }).catch(error => {
      req.log.error({ err: error.message }, 'registration confirmation failed')
      return false
    })
    req.log.info({ event: event.id, participants: rows.length }, 'registration')
    return {
      participants: rows,
      total: fee === null ? null : fee * registered,
      mail_sent: mailSent,
    }
  })

  // the picture of a signature, for those with signatures.read (the database decides, as the user); every look is logged
  app.get('/api/registrations/:submission/signature', async (req, reply) => {
    const { submission } = req.params
    if (!/^[0-9a-f-]{36}$/i.test(submission)) {
      throw new HttpError(400, 'Ungültige Anfrage.')
    }
    if (!vault.configured) {
      throw new HttpError(503, 'Der Schlüssel für vertrauliche Daten fehlt auf dem Server (DATA_KEY).')
    }
    const [row] = await db.asUser(req.claims, tx => tx`
      select s.organization_id, s.image, s.signed_name, s.signed_at, s.consent_version, e.title
      from public.registration_signatures s
      join public.registration_submissions r on r.id = s.submission_id
      join public.events e on e.id = r.event_id
      where s.submission_id = ${submission}`)
    if (!row) {
      throw new HttpError(404, 'Zu dieser Anmeldung gibt es keine Unterschrift, oder du darfst sie nicht sehen.')
    }
    let png
    try {
      png = Buffer.from(vault.open(row.image, context(row.organization_id, 'signature', submission)), 'base64')
    } catch (error) {
      req.log.error({ err: String(error), submission }, 'signature cannot be decrypted (DATA_KEY changed?)')
      throw new HttpError(500, 'Die Unterschrift lässt sich nicht entschlüsseln.')
    }
    await db.logEvent(row.organization_id, req.claims.sub, 'signature.read', 'privacy', `${row.signed_name}: ${row.title}`,
      { event: row.title }, { submission_id: submission })
    return reply
      .header('content-type', 'image/png')
      .header('cache-control', 'no-store')
      .header('x-signed-at', row.signed_at.toISOString())
      .header('x-signed-name', encodeURIComponent(row.signed_name))
      .header('x-consent-version', row.consent_version)
      .send(png)
  })

  /** confirmation to the contact, from the organization's first sender */
  async function confirm ({ event, org, data, rows, fee }) {
    const sender = (org.settings?.mail_senders ?? [])[0]
    const mailer = await mailers.forOrg(event.organization_id)
    if (mailer.dryRun || !sender) {
      return false
    }
    // a stranger's address gets a few mails per hour at most
    if (!perRecipient.hit(data.contact.email.toLowerCase(), MAX_MAILS_PER_ADDRESS)) {
      return false
    }
    const when = new Intl.DateTimeFormat('de-DE', {
      dateStyle: 'full', ...(event.all_day ? {} : { timeStyle: 'short' }), timeZone: 'Europe/Berlin',
    }).format(event.starts_at)
    const registered = rows.filter(r => r.status === 'registered').length
    const waiting = rows.length - registered
    const text = [
      // no free text of the form (names): anyone can type any address into it
      'Hallo,',
      '',
      `danke für die Anmeldung zu „${event.title}“ am ${when}${event.location ? ` (${event.location})` : ''}: ${registered} ${registered === 1 ? 'Person' : 'Personen'} angemeldet${waiting > 0 ? `, ${waiting} auf der Warteliste` : ''}.`,
      '',
      ...(fee ? [`Kosten: ${formatEuro(fee)} pro Person, zusammen ${formatEuro(fee * registered)}.`, ''] : []),
      ...(event.registration_info ? [event.registration_info, ''] : []),
      `Die Anmeldung: ${publicUrl}/anmeldung/${event.registration_slug}`,
      '',
      'Gut Pfad!',
      org.name,
    ].join('\n')
    const subject = `Anmeldung: ${event.title}`
    const html = await db.asService(tx => renderMail(tx, {
      organizationId: event.organization_id, subject, bodyHtml: textToHtml(text), org, sender: sender.name, app: publicUrl,
    }))
    await mailer.sendOne({
      from: { name: sender.name, address: sender.address },
      to: { address: data.contact.email },
      subject,
      text,
      html,
    })
    return true
  }
}
