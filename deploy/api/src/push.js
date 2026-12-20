// Web Push (VAPID): sends to all devices of the given logins. Subscriptions that the push service
// reports as gone (404/410) are deleted.
import * as webpush from 'web-push'
import { handleHook } from './hooks.js'

// send: replaceable for tests (web-push 4 is an ES module whose exports cannot be reassigned)
export function createPush ({ publicKey, privateKey, subject, db, log, send = webpush.sendNotification }) {
  const enabled = Boolean(publicKey && privateKey)
  if (enabled) {
    webpush.setVapidDetails(subject || 'mailto:admin@example.org', publicKey, privateKey)
  }

  /**
   * Every notification first lands in the logins' notification center (table notifications, the bell in the app), then goes as a
   * Web Push to their devices. payload: { title, body, url, topic } (topic = what it is about, the icon in the app).
   * kind: which account preference may switch the push off ('feed', 'hooks', or 'push' for the rest); the master switch 'push'
   * always counts. Those choices only concern the devices: the notification center always gets everything.
   * Returns the number of devices reached.
   */
  async function sendToAccounts (accountIds, payload, kind = 'push') {
    const ids = [...new Set(accountIds.filter(Boolean))]
    if (ids.length === 0) {
      return 0
    }
    const stored = await store(ids, payload)
    if (!enabled) {
      return 0
    }
    const subs = await db.asService(tx => tx`
      select s.id, s.account_id, s.endpoint, s.p256dh, s.auth from public.push_subscriptions s
      where s.account_id = any(${ids})
        and not exists (select 1 from public.account_preferences q
                        where q.account_id = s.account_id and q.key in ('push', ${kind}) and not q.enabled)`)
    let sent = 0
    await Promise.all(subs.map(async s => {
      // the id lets a click on the push mark the notification as read
      const body = { title: payload.title, body: payload.body, url: payload.url, id: stored.get(s.account_id) }
      try {
        await send({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, JSON.stringify(body), { TTL: 24 * 3600 })
        sent++
        await db.asService(tx => tx`update public.push_subscriptions set last_used_at = now() where id = ${s.id}`)
      } catch (error) {
        if (error.statusCode === 404 || error.statusCode === 410) {
          await db.asService(tx => tx`delete from public.push_subscriptions where id = ${s.id}`)
        } else {
          log.warn({ err: error.message, status: error.statusCode }, 'push failed')
        }
      }
    }))
    return sent
  }

  /** writes one notification per login that exists (Authentik users who never signed in have none); returns account id -> notification id */
  async function store (ids, payload) {
    const row = notificationRow(payload)
    try {
      const rows = await db.asService(tx => tx`
        insert into public.notifications (account_id, topic, title, body, url)
        select a.id, ${row.topic}, ${row.title}, ${row.body}, ${row.url} from public.accounts a where a.id = any(${ids}::uuid[])
        returning id, account_id`)
      return new Map(rows.map(r => [r.account_id, r.id]))
    } catch (error) {
      // the push still goes out when storing fails
      log.error({ err: error.message }, 'notification not stored')
      return new Map()
    }
  }

  return { enabled, publicKey, sendToAccounts }
}

/** what is stored of a push payload: the limits of the table, and only addresses of this app */
export function notificationRow ({ title, body, url, topic }) {
  const cut = (text, max) => {
    const t = String(text ?? '').trim()
    return t.length > max ? `${t.slice(0, max - 1)}…` : t
  }
  const path = typeof url === 'string' && url.startsWith('/') && !url.startsWith('//') ? cut(url, 1000) : ''
  return { topic: cut(topic, 40), title: cut(title, 200) || 'SMS', body: cut(body, 1000), url: path }
}

/** what one notification from the database means: who gets which push */
export async function handleNotification (event, deps) {
  const { db, push, authentik, log } = deps
  switch (event.type) {
    case 'hook': {
      await handleHook(event, deps)

      break
    }
    case 'mail_pending': {
      const rows = await db.asService(tx => tx`
      select m.subject, r.authentik_group from public.mails m
      join public.roles r on r.organization_id = m.organization_id
        and ('mails.approve' = any(r.permissions) or 'all' = any(r.permissions))
      where m.id = ${event.mail_id} and r.authentik_group is not null`)
      if (rows.length === 0 || !authentik.configured) {
        return
      }
      const members = await Promise.all(rows.map(r => authentik.groupMembers(r.authentik_group)))
      const approvers = [...new Set(members.flat().map(u => u.uuid))].filter(id => id !== event.by)
      const sent = await push.sendToAccounts(approvers, {
        title: 'Mail wartet auf Freigabe', body: rows[0].subject || '(ohne Betreff)', url: `/mails/${event.mail_id}`, topic: 'mail',
      })
      log.info({ mail: event.mail_id, approvers: approvers.length, sent }, 'mail_pending notified')

      break
    }
    case 'ledger_pending': {
      // a booking from the approval limit waits for a second person with ledger.approve (the Stammesführung)
      const [entry] = await db.asService(tx => tx`select text, amount_cents from public.ledger_entries where id = ${event.entry_id}`)
      const roles = await db.asService(tx => tx`
        select r.authentik_group from public.roles r
        where r.organization_id = ${event.organization_id} and ('ledger.approve' = any(r.permissions) or 'all' = any(r.permissions))
          and r.authentik_group is not null`)
      if (!entry || roles.length === 0 || !authentik.configured) {
        return
      }
      const members = await Promise.all(roles.map(r => authentik.groupMembers(r.authentik_group)))
      const approvers = [...new Set(members.flat().map(u => u.uuid))].filter(id => id !== event.by)
      const euro = new Intl.NumberFormat('de-DE', { style: 'currency', currency: 'EUR' }).format(Number(entry.amount_cents) / 100)
      const sent = await push.sendToAccounts(approvers, {
        title: 'Buchung wartet auf Freigabe', body: `${entry.text} (${euro})`, url: '/kassenbuch', topic: 'ledger',
      })
      log.info({ entry: event.entry_id, approvers: approvers.length, sent }, 'ledger_pending notified')

      break
    }
    case 'ledger_decided': {
      // the one who submitted the booking hears whether it was approved or sent back
      const [entry] = await db.asService(tx => tx`select text, reject_note from public.ledger_entries where id = ${event.entry_id}`)
      if (!entry || !event.to) {
        return
      }
      const approved = event.decision === 'approved'
      await push.sendToAccounts([event.to], {
        title: approved ? 'Buchung freigegeben' : 'Buchung zurückgewiesen',
        body: approved || !entry.reject_note ? entry.text : `${entry.text}: ${entry.reject_note}`,
        url: '/kassenbuch',
        topic: 'ledger',
      })

      break
    }
    case 'ledger_claim': {
      // a reimbursement claim changed its status: who has to act next hears about it, the claimant hears the result
      const [claim] = await db.asService(tx => tx`select title, claimant_name, status_note from public.ledger_claims where id = ${event.claim_id}`)
      if (!claim) {
        return
      }
      const members = async permission => {
        const roles = await db.asService(tx => tx`
          select r.authentik_group from public.roles r
          where r.organization_id = ${event.organization_id} and (${permission} = any(r.permissions) or 'all' = any(r.permissions)) and r.authentik_group is not null`)
        if (roles.length === 0 || !authentik.configured) {
          return []
        }
        const lists = await Promise.all(roles.map(r => authentik.groupMembers(r.authentik_group)))
        return [...new Set(lists.flat().map(u => u.uuid))]
      }
      const toClaimant = (title, body) => push.sendToAccounts([event.to], { title, body, url: '/auslagen', topic: 'ledger' })
      const toTeam = (ids, title) => push.sendToAccounts(ids.filter(id => id !== event.to && id !== event.by), {
        title, body: `${claim.title} (${claim.claimant_name})`, url: '/kassenbuch?tab=claims', topic: 'ledger',
      })
      switch (event.status) {
        case 'submitted': {
          await toTeam(await members('ledger.write'), 'Neue Auslage zur Prüfung')
          break
        }
        case 'checked': {
          await toTeam(await members('ledger.approve'), 'Auslage wartet auf Genehmigung')
          break
        }
        case 'approved': {
          await toTeam(await members('ledger.write'), 'Auslage genehmigt: zu erstatten')
          await toClaimant('Deine Auslage ist genehmigt', claim.title)
          break
        }
        case 'rejected': {
          await toClaimant('Deine Auslage wurde abgelehnt', claim.status_note ? `${claim.title}: ${claim.status_note}` : claim.title)
          break
        }
        case 'paid': {
          await toClaimant('Deine Auslage ist erstattet', claim.title)
          break
        }
      // No default
      }

      break
    }
    case 'feed_post': {
    // everyone subscribed to the event's feed, except the author
      const [post] = await db.asService(tx => tx`
      select p.body, e.title, (select count(*)::int from public.gallery_photos g where g.post_id = p.id) as photos
      from public.event_posts p join public.events e on e.id = p.event_id where p.id = ${event.post_id}`)
      if (!post) {
        return
      }
      const subs = await db.asService(tx => tx`select account_id from public.feed_subscriptions where event_id = ${event.event_id}`)
      const recipients = subs.map(s => s.account_id).filter(id => id !== event.by)
      const text = post.body.trim().replace(/\s+/g, ' ')
      const sent = await push.sendToAccounts(recipients, {
        title: `Neu: ${post.title}`,
        body: text ? (text.length > 120 ? `${text.slice(0, 117)}…` : text) : 'Neue Fotos',
        url: `/termine/${event.event_id}/feed`,
        topic: 'feed',
      }, 'feed')
      log.info({ post: event.post_id, recipients: recipients.length, sent }, 'feed_post notified')

      break
    }
  // No default
  }
}

/** reacts to pg_notify('sms_notify', ...) from the database */
export async function listenForNotifications (deps) {
  await deps.db.sql.listen('sms_notify', async raw => {
    try {
      await handleNotification(JSON.parse(raw), deps)
    } catch (error) {
      deps.log.error({ err: error.message }, 'notification failed')
    }
  })
}

const MARKER = '00000000-0000-0000-0000-000000000000'

/**
 * New self-registrations (members of the installation's waiting group in Authentik that were not announced yet) go as a push to everyone who
 * may approve them: the members of roles with org.admin, persons.write or all in any organization, and Authentik's administrators
 * (superusers, read through the user list: the service account may not see their group).
 * The first run only records what is waiting (no push for old registrations). Returns the number of new registrations.
 */
export async function notifyRegistrations ({ db, push, authentik, log, pendingGroup = 'Pending Approval' }) {
  if (!authentik.configured) {
    return 0
  }
  const group = await authentik.groupByName(pendingGroup)
  if (!group) {
    return 0
  }
  const waiting = (await authentik.groupMembers(group.pk)).filter(u => !u.is_superuser && !u.type?.includes('service_account'))
  const known = new Set((await db.asService(tx => tx`select account_id::text as id from public.registration_notices`)).map(r => r.id))
  const first = !known.has(MARKER)
  const fresh = waiting.filter(u => !known.has(u.uuid))
  if (first || fresh.length > 0) {
    await db.asService(tx => tx`
      insert into public.registration_notices (account_id)
      select unnest(${[...(first ? [MARKER] : []), ...fresh.map(u => u.uuid)]}::uuid[]) on conflict do nothing`)
  }
  if (first || fresh.length === 0) {
    return 0
  }
  const roles = await db.asService(tx => tx`
    select authentik_group from public.roles
    where authentik_group is not null and ('org.admin' = any (permissions) or 'persons.write' = any (permissions) or 'all' = any (permissions))`)
  const groups = [...new Set(roles.map(r => r.authentik_group))]
  const members = (await Promise.all(groups.map(g => authentik.groupMembers(g)))).flat()
  const approvers = [...new Set([...members, ...await authentik.superusers()].map(u => u.uuid))]
  for (const user of fresh) {
    const sent = await push.sendToAccounts(approvers, {
      title: 'Neue Registrierung',
      body: `${user.name || user.email} (${user.email}) wartet auf Freischaltung.`,
      url: '/verwaltung/zugaenge?tab=freischaltungen',
      topic: 'registration',
    })
    log.info({ account: user.uuid, approvers: approvers.length, sent }, 'registration notified')
  }
  return fresh.length
}
