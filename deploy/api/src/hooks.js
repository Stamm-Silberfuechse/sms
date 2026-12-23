// Notifications about events (#73, #63). Something happens in the database (pg_notify 'sms_notify': type 'hook' from
// app.hook_announce(), or one of the older types that push.js maps onto the same shape). dispatch() then decides who hears about it:
//   1. the standard recipients sms-api always tells (e.g. the approvers of a mail, the claimant of a claim), with their own text,
//   2. the recipients of the enabled hooks of that area and event (Verwaltung → Benachrichtigungen): the creator, the actor, the
//      members of chosen roles, but only those who may see the object (row-level security as that login, see visibleTo()).
// Every recipient gets exactly one notification in the notification center; push and mail follow the recipient's own choices in
// Mein Konto (push.js). The texts come from the catalog public.hook_events (migration 0105); nothing of health or bank data is in them.

const IDENT = /^[a-z_]+$/

/** the catalog entry of an area and event, or null */
export async function catalogEntry (db, area, event) {
  const [row] = await db.asService(tx => tx`select * from public.hook_events where area = ${area} and event = ${event}`)
  return row ?? null
}

/** "Lea S." for a login in an organization (the member's first name and initial, else the login's name; never the address) */
export async function actorName (db, org, account) {
  if (!account) {
    return ''
  }
  const [row] = await db.asService(tx => tx`
    select coalesce(
      (select p.first_name || coalesce(' ' || nullif(left(p.last_name, 1), '') || '.', '') from public.persons p
       where p.account_id = ${account} and (${org}::uuid is null or p.organization_id = ${org}::uuid) order by p.created_at limit 1),
      nullif(a.name, ''), '') as name
    from public.accounts a where a.id = ${account}`)
  return row?.name ?? ''
}

/** the notification of a hook: { title, body, url } from the catalog entry and the event */
export function hookMessage (entry, { title, detail, ref, count }, { actor = '', notes = [] } = {}) {
  const lines = [
    detail || '',
    count > 1 ? `Anzahl: ${count}` : '',
    actor ? `Von ${actor}` : '',
    ...notes,
  ].filter(Boolean)
  const url = !entry.path || (entry.path.includes('{ref}') && !ref) ? '' : entry.path.replace('{ref}', ref ?? '')
  return { title: title ? `${entry.title}: ${title}` : entry.title, body: lines.join('\n'), url }
}

/**
 * The roles of an organization with their Authentik members: { slug, roles: Map<account, role keys> }. Needed to sign in as a recipient
 * for the visibility check: a login sees what its roles let it see.
 */
export async function organizationRoles (org, { db, authentik }) {
  const [o] = await db.asService(tx => tx`select slug from public.organizations where id = ${org}`)
  const roles = await db.asService(tx => tx`
    select key, authentik_group from public.roles where organization_id = ${org} and authentik_group is not null`)
  const members = new Map()
  if (authentik.configured) {
    const lists = await Promise.all(roles.map(async r => ({ key: r.key, users: await authentik.groupMembers(r.authentik_group) })))
    for (const { key, users } of lists) {
      for (const u of users) {
        members.set(u.uuid, [...(members.get(u.uuid) ?? []), key])
      }
    }
  }
  return { slug: o?.slug ?? '', members }
}

/**
 * May this login see the object of the event? While the row exists: the row-level security of the catalog's check table, as the
 * login with its roles. Otherwise (deleted, or nothing to check): the catalog's gate permission (null = every member of the organization).
 */
export async function visibleTo (account, entry, event, org, { slug, members }, { db }) {
  const claims = { sub: account, role: 'authenticated', sms: { roles: slug ? { [slug]: members.get(account) ?? [] } : {} } }
  const columns = Object.keys(event.key ?? {})
  const checkable = entry.check_table && IDENT.test(entry.check_table) && columns.length > 0 && columns.every(c => IDENT.test(c))
  const where = columns.map((c, i) => `"${c}" = $${i + 1}`).join(' and ')
  const values = columns.map(c => event.key[c])
  if (checkable) {
    const exists = await db.asService(tx => tx.unsafe(`select 1 from public."${entry.check_table}" where ${where} limit 1`, values))
    if (exists.length > 0) {
      const seen = await db.asUser(claims, tx => tx.unsafe(`select 1 from public."${entry.check_table}" where ${where} limit 1`, values))
      return seen.length > 0
    }
  }
  return db.asUser(claims, async tx => {
    const [{ ok }] = await tx`select case when ${entry.gate}::text is null then app.is_member(${org}::uuid) else app.can(${org}::uuid, ${entry.gate}::text) end as ok`
    return ok
  })
}

/** the logins a hook names: the creator, the actor, the members of its roles (before the visibility check) */
export function hookCandidates (hook, event, { members }) {
  const ids = new Set()
  if (hook.to_creator && event.created_by) {
    ids.add(event.created_by)
  }
  if (hook.to_actor && event.by) {
    ids.add(event.by)
  }
  for (const [account, keys] of members) {
    if (keys.some(k => hook.to_roles.includes(k))) {
      ids.add(account)
    }
  }
  return ids
}

/**
 * Who hears about an event and how: one notification per login. standard: [{ ids, payload, kind }] (sms-api's own recipients, they
 * come first and keep their text); hooks: the hooks to run (default: the enabled ones of the area and event); keepActor: the test
 * button, where the one who clicks counts as a recipient. Returns counts only: { recipients, pushed, mailed }.
 */
export async function dispatch (event, deps, { standard = [], hooks = null, keepActor = false } = {}) {
  const { db, push, log } = deps
  const done = new Set()
  const result = { recipients: 0, pushed: 0, mailed: 0 }
  const add = r => {
    result.pushed += r?.pushed ?? 0
    result.mailed += r?.mailed ?? 0
  }
  for (const group of standard) {
    const ids = [...new Set(group.ids)].filter(id => id && (keepActor || id !== event.by) && !done.has(id))
    if (ids.length > 0) {
      for (const id of ids) {
        done.add(id)
      }
      add(await push.deliver(ids, group.payload, group.kind, { org: event.org ?? null }))
    }
  }

  const entry = await catalogEntry(db, event.area, event.event)
  const list = hooks ?? (entry
    ? await db.asService(tx => tx`
        select * from public.hooks
        where area = ${event.area} and event = ${event.event} and enabled and (${event.org ?? null}::uuid is null or organization_id = ${event.org ?? null}::uuid)`)
    : [])
  if (entry && list.length > 0) {
    // per organization of the hooks (an installation-wide event, e.g. a new registration, reaches the hooks of every organization)
    const byOrg = Map.groupBy(list, h => h.organization_id)
    for (const [org, orgHooks] of byOrg) {
      const roles = await organizationRoles(org, deps)
      const notes = new Map()
      for (const hook of orgHooks) {
        for (const id of hookCandidates(hook, event, roles)) {
          notes.set(id, [...(notes.get(id) ?? []), ...(hook.note ? [hook.note] : [])])
        }
      }
      const ids = []
      for (const id of notes.keys()) {
        if (done.has(id) || (!keepActor && id === event.by)) {
          continue
        }
        if (await visibleTo(id, entry, event, org, roles, deps)) {
          ids.push(id)
        }
      }
      const actor = await actorName(db, org, event.by)
      // recipients with the same notes get the same notification
      const groups = Map.groupBy(ids, id => [...new Set(notes.get(id))].join('\n'))
      for (const [note, members] of groups) {
        for (const id of members) {
          done.add(id)
        }
        const message = hookMessage(entry, event, { actor, notes: note ? note.split('\n') : [] })
        add(await push.deliver(members, { ...message, topic: 'hook' }, 'hooks', { org }))
      }
      log?.info({ area: event.area, event: event.event, org, hooks: orgHooks.length, recipients: ids.length }, 'hooks ran')
    }
  }
  result.recipients = done.size
  return result
}

/**
 * Batched events (catalog batch = true: new photos, attendance): many rows at once become one notification per object, sent after
 * batchMs with the number of rows.
 */
export function createBatcher (run, batchMs = 60_000) {
  const pending = new Map()
  return {
    add (event) {
      const key = `${event.org}|${event.area}|${event.event}|${event.ref}`
      const hit = pending.get(key)
      if (hit) {
        hit.event.count += 1
        return
      }
      const entry = { event: { ...event, count: 1 } }
      pending.set(key, entry)
      const timer = setTimeout(() => {
        pending.delete(key)
        run(entry.event)
      }, batchMs)
      timer.unref?.()
    },
    size: () => pending.size,
  }
}

/** a 'hook' notification from the database: standard recipients where sms-api always tells someone, batching, hooks */
export async function handleHook (event, deps) {
  const entry = await catalogEntry(deps.db, event.area, event.event)
  if (!entry) {
    deps.log.warn({ area: event.area, event: event.event }, 'unknown hook event')
    return
  }
  if (entry.batch && deps.batcher) {
    deps.batcher.add(event)
    return
  }
  await dispatch(event, deps, { standard: await standardRecipients(event, deps) })
}

/** the members of the roles of an organization that hold one of the permissions (through their Authentik groups) */
export async function roleMembers (org, permissions, { db, authentik }) {
  if (!authentik.configured) {
    return []
  }
  const roles = await db.asService(tx => tx`
    select r.authentik_group from public.roles r
    where r.organization_id = ${org} and r.authentik_group is not null
      and (app.expand_permissions(r.permissions) && ${permissions}::text[])`)
  const lists = await Promise.all(roles.map(r => authentik.groupMembers(r.authentik_group)))
  return [...new Set(lists.flat().map(u => u.uuid))]
}

/** who sms-api always tells about a 'hook' event, besides the hooks */
export async function standardRecipients (event, deps) {
  if (event.area === 'rundmails' && event.event === 'pending') {
    return [{
      ids: await roleMembers(event.org, ['mails.approve'], deps),
      payload: { title: 'Mail wartet auf Freigabe', body: event.title || '(ohne Betreff)', url: `/mails/${event.ref}`, topic: 'mail' },
      kind: 'tasks',
    }]
  }
  return []
}
