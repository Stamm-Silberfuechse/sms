// Delivering notifications (#273, #63): every notification first lands in the logins' notification center (table notifications, the
// bell in the app); then it goes as a Web Push (VAPID) to their devices and/or as an e-mail to the login's address, as each login chose
// in Mein Konto per kind (account_preferences 'push:<kind>', 'mail:<kind>', master switch 'push'). Subscriptions that the push service
// reports as gone (404/410) are deleted.
import * as webpush from 'web-push'
import { createBatcher, dispatch, handleHook, roleMembers } from './hooks.js'
import { textToHtml } from './mail.js'

/**
 * The kinds of notifications a login chooses channels for (Mein Konto; mirrored in src/utils/notificationKinds.ts and the check
 * constraint of account_preferences, migration 0105), with the channels that are on while the login chose nothing.
 */
export const KINDS = ['tasks', 'personal', 'hooks', 'feed', 'announcement']
export const DEFAULTS = {
  push: { tasks: true, personal: true, hooks: true, feed: true, announcement: true },
  mail: { tasks: false, personal: false, hooks: false, feed: false, announcement: false },
}

/**
 * The channels of one login for one kind, from its stored choices ({ key: enabled }). Other kinds (the push test) only go as a push,
 * which the master switch can still stop; they never go out as a mail.
 */
export function channelsFor (prefs, kind) {
  const known = KINDS.includes(kind)
  const master = prefs.push !== false
  return {
    push: master && (known ? (prefs[`push:${kind}`] ?? DEFAULTS.push[kind]) : true),
    mail: known && (prefs[`mail:${kind}`] ?? DEFAULTS.mail[kind]),
  }
}

// send: replaceable for tests (web-push 4 is an ES module whose exports cannot be reassigned)
export function createPush ({ publicKey, privateKey, subject, db, log, send = webpush.sendNotification, mailers = null, publicUrl = '' }) {
  const enabled = Boolean(publicKey && privateKey)
  if (enabled) {
    webpush.setVapidDetails(subject || 'mailto:admin@example.org', publicKey, privateKey)
  }

  /**
   * One notification per login: stored, then pushed and/or mailed as the login chose for this kind. payload: { title, body, url, topic }
   * (topic = what it is about, the icon in the app); org: whose sender and mail server a mail uses (null: the first organization that
   * has a sender). Returns { stored, pushed, mailed } (pushed = devices reached).
   */
  async function deliver (accountIds, payload, kind = 'push', { org = null } = {}) {
    const ids = [...new Set(accountIds.filter(Boolean))]
    if (ids.length === 0) {
      return { stored: 0, pushed: 0, mailed: 0 }
    }
    const stored = await store(ids, payload)
    const logins = await db.asService(tx => tx`
      select a.id, a.email, coalesce(jsonb_object_agg(q.key, q.enabled) filter (where q.key is not null), '{}'::jsonb) as prefs
      from public.accounts a left join public.account_preferences q on q.account_id = a.id
      where a.id = any(${ids}::uuid[]) group by a.id`)
    const channels = logins.map(l => ({ ...l, ...channelsFor(l.prefs ?? {}, kind) }))
    const pushed = enabled ? await pushTo(channels.filter(c => c.push).map(c => c.id), payload, stored) : 0
    const mailed = await mailTo(channels.filter(c => c.mail && c.email), payload, org)
    return { stored: stored.size, pushed, mailed }
  }

  /** compatible with the callers before #63: the number of devices reached */
  async function sendToAccounts (accountIds, payload, kind = 'push', options = {}) {
    return (await deliver(accountIds, payload, kind, options)).pushed
  }

  async function pushTo (ids, payload, stored) {
    if (ids.length === 0) {
      return 0
    }
    const subs = await db.asService(tx => tx`
      select s.id, s.account_id, s.endpoint, s.p256dh, s.auth from public.push_subscriptions s where s.account_id = any(${ids}::uuid[])`)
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

  async function mailTo (logins, payload, org) {
    if (logins.length === 0 || !mailers) {
      return 0
    }
    const [sender] = await db.asService(tx => tx`
      select o.id, o.settings -> 'mail_senders' -> 0 as sender from public.organizations o
      where (${org}::uuid is null or o.id = ${org}::uuid) and jsonb_array_length(coalesce(o.settings -> 'mail_senders', '[]'::jsonb)) > 0
      order by o.name limit 1`)
    if (!sender?.sender?.address) {
      log.warn({ org }, 'notification mail: no sender in the organization settings')
      return 0
    }
    const mailer = await mailers.forOrg(sender.id)
    const text = notificationMailText(payload, publicUrl)
    let sent = 0
    for (const { email } of logins) {
      try {
        await mailer.sendOne({ from: { name: sender.sender.name, address: sender.sender.address }, to: email, subject: notificationRow(payload).title, text, html: textToHtml(text) })
        sent++
      } catch (error) {
        log.warn({ err: error.message }, 'notification mail failed')
      }
    }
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
      // push and mail still go out when storing fails
      log.error({ err: error.message }, 'notification not stored')
      return new Map()
    }
  }

  return { enabled, publicKey, deliver, sendToAccounts }
}

/** the text of a notification mail: the notification, the link, where to change the choice */
export function notificationMailText (payload, publicUrl) {
  const row = notificationRow(payload)
  const base = (publicUrl ?? '').replace(/\/$/, '')
  return [
    row.body,
    row.url ? `${base}${row.url}` : '',
    `Diese Mail kommt aus dem Benachrichtigungs-Center. Welche Benachrichtigungen du per Mail oder Push bekommst, stellst du in „Mein Konto“ ein: ${base}/konto`,
  ].filter(Boolean).join('\n\n')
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

const euro = cents => new Intl.NumberFormat('de-DE', { style: 'currency', currency: 'EUR' }).format(Number(cents) / 100)

/**
 * What one notification from the database means. 'hook' comes from app.hook_announce() (migration 0105); the other types are older
 * announcements, mapped here onto an area and event of the catalog so that hooks work for them too: dispatch() sends their standard
 * recipients first and leaves them out of the hooks (one notification per login).
 */
export async function handleNotification (event, deps) {
  const { db } = deps
  switch (event.type) {
    case 'hook': {
      await handleHook(event, deps)
      break
    }
    case 'ledger_pending': {
      // a booking from the approval limit waits for a second person with ledger.approve (the Stammesführung)
      const [entry] = await db.asService(tx => tx`select text, amount_cents, created_by from public.ledger_entries where id = ${event.entry_id}`)
      if (!entry) {
        return
      }
      const approvers = await roleMembers(event.organization_id, ['ledger.approve'], deps)
      await dispatch(ledgerEvent(event, 'pending', entry), deps, {
        standard: [{ ids: approvers, kind: 'tasks', payload: { title: 'Buchung wartet auf Freigabe', body: `${entry.text} (${euro(entry.amount_cents)})`, url: '/kassenbuch', topic: 'ledger' } }],
      })
      break
    }
    case 'ledger_decided': {
      // the one who submitted the booking hears whether it was approved or sent back
      const [entry] = await db.asService(tx => tx`select text, amount_cents, reject_note, created_by from public.ledger_entries where id = ${event.entry_id}`)
      if (!entry) {
        return
      }
      const approved = event.decision === 'approved'
      await dispatch(ledgerEvent(event, approved ? 'approved' : 'rejected', entry), deps, {
        standard: event.to
          ? [{
              ids: [event.to], kind: 'personal', payload: {
                title: approved ? 'Buchung freigegeben' : 'Buchung zurückgewiesen',
                body: approved || !entry.reject_note ? entry.text : `${entry.text}: ${entry.reject_note}`,
                url: '/kassenbuch',
                topic: 'ledger',
              },
            }]
          : [],
      })
      break
    }
    case 'ledger_claim': {
      // a reimbursement claim changed its status: who has to act next hears about it, the claimant hears the result
      const [claim] = await db.asService(tx => tx`select title, claimant_name, amount_cents, status_note from public.ledger_claims where id = ${event.claim_id}`)
      if (!claim) {
        return
      }
      const team = async (permission, title) => ({
        ids: (await roleMembers(event.organization_id, [permission], deps)).filter(id => id !== event.to),
        kind: 'tasks',
        payload: { title, body: `${claim.title} (${claim.claimant_name})`, url: '/kassenbuch?tab=claims', topic: 'ledger' },
      })
      const claimant = (title, body) => ({ ids: [event.to], kind: 'personal', payload: { title, body, url: '/auslagen', topic: 'ledger' } })
      const standard = {
        submitted: async () => [await team('ledger.write', 'Neue Auslage zur Prüfung')],
        checked: async () => [await team('ledger.approve', 'Auslage wartet auf Genehmigung')],
        approved: async () => [claimant('Deine Auslage ist genehmigt', claim.title), await team('ledger.write', 'Auslage genehmigt: zu erstatten')],
        rejected: async () => [claimant('Deine Auslage wurde abgelehnt', claim.status_note ? `${claim.title}: ${claim.status_note}` : claim.title)],
        paid: async () => [claimant('Deine Auslage ist erstattet', claim.title)],
      }[event.status]
      if (!standard) {
        return
      }
      await dispatch({
        area: 'auslagen', event: event.status, org: event.organization_id, key: { id: event.claim_id }, ref: event.claim_id,
        title: claim.title, detail: `${claim.claimant_name} · ${euro(claim.amount_cents)}`, created_by: event.to, by: event.by,
      }, deps, { standard: await standard() })
      break
    }
    case 'feed_post': {
      // everyone subscribed to the event's feed, except the author
      const [post] = await db.asService(tx => tx`
        select p.body, p.author_account, e.title, (select count(*)::int from public.gallery_photos g where g.post_id = p.id) as photos
        from public.event_posts p join public.events e on e.id = p.event_id where p.id = ${event.post_id}`)
      if (!post) {
        return
      }
      const subs = await db.asService(tx => tx`select account_id from public.feed_subscriptions where event_id = ${event.event_id}`)
      const text = post.body.trim().replace(/\s+/g, ' ')
      const body = text ? (text.length > 120 ? `${text.slice(0, 117)}…` : text) : 'Neue Fotos'
      const result = await dispatch({
        area: 'feed', event: 'posted', org: event.organization_id, key: { id: event.post_id }, ref: event.event_id,
        title: post.title, detail: body, created_by: post.author_account, by: event.by,
      }, deps, {
        standard: [{ ids: subs.map(s => s.account_id), kind: 'feed', payload: { title: `Neu: ${post.title}`, body, url: `/termine/${event.event_id}/feed`, topic: 'feed' } }],
      })
      deps.log.info({ post: event.post_id, ...result }, 'feed_post notified')
      break
    }
    // No default
  }
}

function ledgerEvent (event, name, entry) {
  return {
    area: 'kassenbuch', event: name, org: event.organization_id, key: { id: event.entry_id }, ref: event.entry_id,
    title: entry.text, detail: euro(entry.amount_cents), created_by: entry.created_by, by: event.by,
  }
}

/** reacts to pg_notify('sms_notify', ...) from the database */
export async function listenForNotifications (deps) {
  // new photos and attendance come row by row: one notification per gallery or event and minute
  const batcher = deps.batcher ?? createBatcher(event => dispatch(event, deps).catch(error => deps.log.error({ err: error.message }, 'notification failed')))
  deps = { ...deps, batcher }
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
export async function notifyRegistrations (deps) {
  const { db, authentik, log, pendingGroup = 'Pending Approval' } = deps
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
    where authentik_group is not null and (app.expand_permissions(permissions) && array['org.admin', 'persons.write'])`)
  const groups = [...new Set(roles.map(r => r.authentik_group))]
  const members = (await Promise.all(groups.map(g => authentik.groupMembers(g)))).flat()
  const approvers = [...new Set([...members, ...await authentik.superusers()].map(u => u.uuid))]
  for (const user of fresh) {
    // installation-wide: the hooks of every organization for "Zugänge: neue Registrierung" run too
    const result = await dispatch({
      area: 'zugaenge', event: 'registered', org: null, key: null, ref: null, title: user.name || user.email, detail: user.email, created_by: null, by: null,
    }, deps, {
      standard: [{
        ids: approvers, kind: 'tasks', payload: {
          title: 'Neue Registrierung',
          body: `${user.name || user.email} (${user.email}) wartet auf Freischaltung.`,
          url: '/verwaltung/zugaenge?tab=freischaltungen',
          topic: 'registration',
        },
      }],
    })
    log.info({ account: user.uuid, ...result }, 'registration notified')
  }
  return fresh.length
}
