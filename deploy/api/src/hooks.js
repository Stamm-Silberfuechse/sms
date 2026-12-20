// Hooks (#73): what the administration configured in Verwaltung → Benachrichtigungen. The database announces an event
// (pg_notify 'sms_notify', type 'hook': app.notify_fundsache() for Fundsachen); this finds the enabled hooks of that area and event,
// resolves the recipients and sends a mail or a push to each. A new area = a trigger in the database, texts here, the area in the app's catalog.
import { textToHtml } from './mail.js'

/** per area and event: the title of the message, the verb of the sentence and the object's name for the sentence */
export const HOOK_TEXTS = {
  fundsachen: {
    noun: 'die Fundsache',
    path: id => `/fundsachen?id=${id}`,
    events: {
      created: { title: 'Fundsache angelegt', verb: 'angelegt' },
      updated: { title: 'Fundsache geändert', verb: 'geändert' },
      claimed: { title: 'Fundsache als abgeholt markiert', verb: 'als abgeholt markiert' },
      archived: { title: 'Fundsache archiviert', verb: 'archiviert' },
      deleted: { title: 'Fundsache gelöscht', verb: 'gelöscht' },
    },
  },
}

/** { title, body, path } of a message; path is empty when there is nothing to open any more (deleted) */
export function hookMessage (area, event, { title, actor, id }) {
  const texts = HOOK_TEXTS[area]
  const e = texts?.events[event]
  if (!e) {
    return null
  }
  return {
    title: `${e.title}: ${title}`,
    body: `${actor || 'Jemand'} hat ${texts.noun} „${title}“ ${e.verb}.`,
    path: event === 'deleted' ? '' : texts.path(id),
  }
}

/**
 * The logins that get the hook: the creator and/or the actor of the event, the members of the chosen roles (through their Authentik
 * groups). The actor is left out (nobody is notified about their own action) unless keepActor (the test button).
 */
export async function hookRecipients (hook, event, { db, authentik }, { keepActor = false } = {}) {
  const ids = new Set()
  if (hook.to_creator && event.created_by) {
    ids.add(event.created_by)
  }
  if (hook.to_actor && event.by) {
    ids.add(event.by)
  }
  if (hook.to_roles?.length > 0 && authentik.configured) {
    const groups = await db.asService(tx => tx`
      select authentik_group from public.roles
      where organization_id = ${event.org} and key = any(${hook.to_roles}) and authentik_group is not null`)
    const members = await Promise.all(groups.map(g => authentik.groupMembers(g.authentik_group)))
    for (const user of members.flat()) {
      ids.add(user.uuid)
    }
  }
  if (!keepActor) {
    ids.delete(event.by)
  }
  return [...ids]
}

/** sends one hook for one event; returns { recipients, sent } (counts only, no addresses) */
export async function runHook (hook, event, { db, push, mailers, authentik, publicUrl, log }, options) {
  const [actor] = event.by ? await db.asService(tx => tx`select name, email from public.accounts where id = ${event.by}`) : []
  const message = hookMessage(event.area, event.event, { title: event.title, actor: actor?.name || actor?.email, id: event.id })
  if (!message) {
    return { recipients: 0, sent: 0 }
  }
  const recipients = await hookRecipients(hook, event, { db, authentik }, options)
  let sent = 0
  if (hook.action === 'push') {
    sent = await push.sendToAccounts(recipients, { title: message.title, body: message.body, topic: 'hook', ...(message.path ? { url: message.path } : {}) }, 'hooks')
  } else if (recipients.length > 0) {
    const [org] = await db.asService(tx => tx`select name, settings from public.organizations where id = ${event.org}`)
    const sender = (org?.settings?.mail_senders ?? [])[0]
    if (sender) {
      const mailer = await mailers.forOrg(event.org)
      const addresses = await db.asService(tx => tx`
        select email from public.accounts where id = any(${recipients}) and coalesce(email, '') <> ''`)
      const link = message.path ? `${publicUrl}${message.path}` : ''
      const text = `${message.body}${link ? `\n\n${link}` : ''}${hook.note ? `\n\n${hook.note}` : ''}\n\nGut Pfad!`
      for (const { email } of addresses) {
        try {
          await mailer.sendOne({ from: { name: sender.name, address: sender.address }, to: email, subject: message.title, text, html: textToHtml(text) })
          sent++
        } catch (error) {
          log.warn({ err: error.message, hook: hook.id }, 'hook mail failed')
        }
      }
    } else {
      log.warn({ hook: hook.id }, 'hook mail: no sender in the organization settings')
    }
  }
  return { recipients: recipients.length, sent }
}

/** a notification of type 'hook' from the database */
export async function handleHook (event, deps) {
  const hooks = await deps.db.asService(tx => tx`
    select * from public.hooks
    where organization_id = ${event.org} and area = ${event.area} and event = ${event.event} and enabled`)
  for (const hook of hooks) {
    const result = await runHook(hook, event, deps)
    deps.log.info({ hook: hook.id, area: event.area, event: event.event, ...result }, 'hook ran')
  }
}
