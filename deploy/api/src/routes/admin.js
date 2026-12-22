// Logins and roles of an organization, through the Authentik service account.
//   roles:   org.admin      (a role = membership in its Authentik group)
//   logins:  persons.write  (link a member to an existing login, or invite them)
import { randomUUID } from 'node:crypto'
import { HttpError, requirePermission } from '../errors.js'
import { textToHtml } from '../mail.js'
import { cleanupStorage } from '../storage-cleanup.js'
import { renderMail } from '../templates.js'
import { makeVariant, missingVariants } from '../thumbs.js'

const EMAIL = /^[^@\s]+@[^\s@][^\s.@]*\.[^\s@]+$/

export default async function admin (app, { db, mailers, authentik, accessGroup = '', pendingGroupName = 'Pending Approval', storageUrl, serviceKey, storageBackend = async () => 'file' }) {
  app.addHook('onRequest', async req => {
    if (!authentik.configured && !req.url.startsWith('/api/admin/storage/')) {
      throw new HttpError(503, 'Die Anbindung an Authentik ist nicht eingerichtet (AUTHENTIK_API_TOKEN).')
    }
  })

  async function personOrg (personId) {
    const [p] = await db.asService(tx => tx`
      select p.id, p.organization_id, p.first_name, p.last_name, p.email, p.account_id, o.name as org_name, o.settings
      from public.persons p join public.organizations o on o.id = p.organization_id where p.id = ${personId}`)
    if (!p) {
      throw new HttpError(404, 'Diese Person gibt es nicht.')
    }
    return p
  }

  // ---- logins managed from the app (Authentik stays for sign-in, registration and password flows)
  // this installation's own waiting group (AUTHENTIK_PENDING_GROUP, filled by its own registration flow), not the one every
  // Authentik application shares (#234)
  let pending = null
  async function pendingGroup () {
    pending ??= await authentik.groupByName(pendingGroupName)
    return pending
  }

  /**
   * What lets a login open this installation's app at all: membership in the Authentik group the application is bound to
   * (AUTHENTIK_ACCESS_GROUP, e.g. "SMS Beta Nutzer"; invited logins get it from the invitation flow). Approving a
   * registration, giving a role and linking a login to a member grant it, so these need no visit to Authentik.
   */
  let access = null
  async function accessGroupOf () {
    if (!accessGroup) {
      return null
    }
    access ??= await authentik.groupByName(accessGroup)
    if (!access) {
      throw new HttpError(500, `Die Authentik-Gruppe „${accessGroup}“ für den Zugang zur App gibt es nicht.`)
    }
    return access
  }
  async function grantAccess (user) {
    if (!accessGroup) {
      return
    }
    await accessGroupOf()
    if (!(user.groups ?? []).includes(access.pk)) {
      await authentik.addToGroup(access.pk, user.pk)
    }
  }

  /** the pending self-registrations: new accounts that wait for approval */
  async function pendingUsers () {
    const group = await pendingGroup()
    return group ? authentik.groupMembers(group.pk) : []
  }

  /**
   * The login a request is about. Refuses what the platform must never touch: administrators (superusers), service
   * accounts, and the caller itself. Only logins of this organization: linked to one of its persons, holding one of its
   * roles, or waiting for approval.
   */
  async function managedUser (req, org, uuid) {
    const user = await authentik.userByUuid(uuid)
    if (!user) {
      throw new HttpError(404, 'Diesen Login gibt es nicht (mehr).')
    }
    if (user.is_superuser || user.type?.includes('service_account') || user.username === 'akadmin') {
      throw new HttpError(403, 'Konten der Administration und technische Konten verwaltest du direkt in Authentik.')
    }
    if (user.uuid === req.claims.sub) {
      throw new HttpError(403, 'Das eigene Konto änderst du unter „Mein Konto“.')
    }
    const [{ linked, roles }] = await db.asService(tx => tx`
      select (exists (select 1 from public.persons where organization_id = ${org} and account_id = ${uuid})
              or exists (select 1 from public.household_logins where organization_id = ${org} and account_id = ${uuid})) as linked,
             coalesce(array_agg(authentik_group::text) filter (where authentik_group is not null), '{}') as roles
      from public.roles where organization_id = ${org}`)
    const waiting = (await pendingGroup())?.pk
    if (!linked && !(user.groups ?? []).some(g => roles.includes(g) || g === waiting)) {
      throw new HttpError(404, 'Diesen Login gibt es hier nicht.')
    }
    // an account of the identity provider that has nothing to do with this installation (other apps, other installations) is not managed here
    await requireOurs(user)
    return user
  }

  /** the login belongs to this installation: it may open the app (access group) or waits for approval */
  async function requireOurs (user) {
    const group = await accessGroupOf()
    if (group && !(user.groups ?? []).some(g => g === group.pk || g === pending?.pk)) {
      throw new HttpError(404, 'Diesen Login gibt es hier nicht.')
    }
  }

  /** an account that a caller may link to a person: not an administrator or technical account, and one of this installation (#231) */
  async function linkable (user) {
    const refuse = () => new HttpError(404, 'Mit dieser E-Mail-Adresse lässt sich kein Login verknüpfen.')
    if (!user || user.is_superuser || user.type?.includes('service_account') || user.username === 'akadmin') {
      throw refuse()
    }
    await pendingGroup()
    try {
      await requireOurs(user)
    } catch {
      throw refuse()
    }
    return user
  }

  async function logAction (req, org, account, action, details = {}) {
    await db.asService(tx => tx`
      insert into public.login_log (organization_id, account_id, action, details, by)
      values (${org}, ${account}, ${action}, ${tx.json(details)}, ${req.claims.sub})`)
    req.log.info({ org, account, action, by: req.claims.sub }, 'login action')
  }

  const setBlock = (org, account, reason, by) => db.asService(tx => tx`
    insert into public.login_blocks (organization_id, account_id, reason, by) values (${org}, ${account}, ${reason}, ${by})
    on conflict (organization_id, account_id) do update set reason = excluded.reason, by = excluded.by, created_at = now()`, by)

  const allowed = (req, org) => requirePermission(db, req.claims, org, 'org.admin', 'persons.write')
  // blocking, signing out and resetting the second factor touch the account itself: the administration only (#231)
  const adminOnly = (req, org) => requirePermission(db, req.claims, org, 'org.admin')

  /** everyone with a role or a linked person in the organization, and open invitations */
  app.get('/api/admin/logins', async req => {
    const org = req.query.org
    await requirePermission(db, req.claims, org, 'org.admin', 'persons.write')
    const { roles, persons, households, blocks, leftovers, accounts, invitations } = await db.asService(async tx => ({
      roles: await tx`select key, name, color, authentik_group from public.roles where organization_id = ${org} order by sort`,
      persons: await tx`select id, first_name, last_name, account_id, status, member_until from public.persons
                        where organization_id = ${org} and account_id is not null`,
      households: await tx`select l.account_id, h.id, h.name from public.household_logins l
                           join public.households h on h.id = l.household_id where l.organization_id = ${org}`,
      blocks: await tx`select account_id from public.login_blocks where organization_id = ${org} and reason = 'blocked'`,
      // logins whose person was deleted (#27): the Authentik administration deletes them, or they are linked again
      leftovers: await tx`select account_id, person_name, deleted_at from public.login_leftovers where organization_id = ${org}`,
      accounts: await tx`select a.id, a.email, a.name, a.last_seen_at from public.accounts a
                         where a.id in (select account_id from public.persons where organization_id = ${org} and account_id is not null)
                            or a.id in (select account_id from public.household_logins where organization_id = ${org})
                            or a.id in (select account_id from public.login_leftovers where organization_id = ${org})`,
      invitations: await tx`select i.id, i.person_id, i.email, i.link, i.expires_at, i.created_at, p.first_name, p.last_name
                            from public.login_invitations i join public.persons p on p.id = i.person_id
                            where i.organization_id = ${org} and i.accepted_at is null and i.expires_at > now()
                            order by i.created_at desc`,
    }))

    const logins = new Map()
    const login = (id, data) => {
      const current = logins.get(id) ?? { account_id: id, name: '', email: '', last_login: null, blocked: false, superuser: false, roles: [], persons: [], households: [] }
      Object.assign(current, Object.fromEntries(Object.entries(data).filter(([, v]) => v !== undefined && v !== null && v !== '')))
      logins.set(id, current)
      return current
    }
    for (const a of accounts) {
      login(a.id, { email: a.email, name: a.name, last_login: a.last_seen_at })
    }
    for (const p of persons) {
      login(p.account_id, {}).persons.push({ id: p.id, name: `${p.first_name} ${p.last_name}`, former: p.status === 'former' })
    }
    for (const h of households) {
      login(h.account_id, {}).households.push({ id: h.id, name: h.name })
    }
    for (const b of blocks) {
      login(b.account_id, {}).blocked = true
    }
    for (const l of leftovers) {
      login(l.account_id, {}).person_deleted = { name: l.person_name, at: l.deleted_at }
    }
    await Promise.all(roles.filter(r => r.authentik_group).map(async role => {
      for (const u of await authentik.groupMembers(role.authentik_group)) {
        login(u.uuid, { name: u.name, email: u.email, last_login: u.last_login, superuser: u.is_superuser }).roles.push(role.key)
      }
    }))
    // since when, and whether Authentik still lets them in (also for logins without a role)
    await Promise.all([...logins.values()].map(async l => {
      const u = await authentik.userByUuid(l.account_id).catch(() => null)
      if (u) {
        Object.assign(l, { joined: u.date_joined ?? null, active: u.is_active !== false, superuser: Boolean(u.is_superuser) })
        login(l.account_id, { name: u.name, email: u.email, last_login: u.last_login })
      } else {
        Object.assign(l, { joined: null, active: false })
      }
    }))
    return {
      pending: (await pendingUsers()).filter(u => !u.is_superuser && !u.type?.includes('service_account')).length,
      roles: roles.map(({ authentik_group, ...r }) => ({ ...r, assignable: Boolean(authentik_group) })),
      logins: [...logins.values()].toSorted((a, b) => (a.name || a.email).localeCompare(b.name || b.email, 'de')),
      invitations,
    }
  })

  /** self-registrations that wait for approval */
  app.get('/api/admin/registrations', async req => {
    await allowed(req, req.query.org)
    const rejected = new Set((await db.asService(tx => tx`
      select account_id from public.login_blocks where organization_id = ${req.query.org} and reason = 'rejected'`)).map(r => r.account_id))
    return (await pendingUsers()).filter(u => !u.is_superuser && !u.type?.includes('service_account')).map(u => ({
      account_id: u.uuid, name: u.name, email: u.email, rejected: rejected.has(u.uuid), registered_at: u.date_joined ?? null,
    }))
  })

  /** approving = leaving the installation's waiting group; optionally the login is linked to a member right away */
  app.post('/api/admin/registrations/:uuid/approve', async req => {
    const org = req.body?.org
    await allowed(req, org)
    const user = await managedUser(req, org, req.params.uuid)
    const group = await pendingGroup()
    if (!group || !(user.groups ?? []).includes(group.pk)) {
      throw new HttpError(409, 'Diese Registrierung ist schon freigeschaltet.')
    }
    const personId = req.body?.person_id ?? null
    if (personId) {
      const person = await personOrg(personId)
      if (person.organization_id !== org) {
        throw new HttpError(404, 'Diese Person gibt es nicht.')
      }
      await requirePermission(db, req.claims, org, 'persons.write')
      // the same login again is fine: an earlier approval may have stopped half way
      if (person.account_id && person.account_id !== user.uuid) {
        throw new HttpError(409, 'Diese Person hat schon einen Login.')
      }
    }
    // The database first: a login that never signed in to the app has no row in accounts yet (persons.account_id
    // refers to it). If this fails, the registration stays pending and can be approved again.
    await db.asService(async tx => {
      await tx`delete from public.login_blocks where organization_id = ${org} and account_id = ${user.uuid}`
      if (personId) {
        await tx`insert into public.accounts (id, email, name) values (${user.uuid}, ${user.email ?? ''}, ${user.name ?? ''})
                 on conflict (id) do update set email = excluded.email, name = excluded.name`
        await tx`update public.persons set account_id = ${user.uuid} where id = ${personId} and (account_id is null or account_id = ${user.uuid})`
      }
    }, req.claims.sub)
    // access first: if leaving the pending group fails afterwards, approving again is harmless
    await grantAccess(user)
    await authentik.removeFromGroup(group.pk, user.pk)
    await logAction(req, org, user.uuid, 'approved', { person: personId })
    return { ok: true }
  })

  /** a turned-down registration stays in the pending group (it can't sign in to the app anyway); it is only marked */
  app.post('/api/admin/registrations/:uuid/reject', async req => {
    const org = req.body?.org
    await allowed(req, org)
    const user = await managedUser(req, org, req.params.uuid)
    await setBlock(org, user.uuid, 'rejected', req.claims.sub)
    await logAction(req, org, user.uuid, 'rejected')
    return { ok: true }
  })

  /** blocking = no access to this organization's data; the login itself keeps working in Authentik */
  app.post('/api/admin/logins/:uuid/blocked', async req => {
    const { org, blocked } = req.body ?? {}
    await adminOnly(req, org)
    const user = await managedUser(req, org, req.params.uuid)
    await (blocked ? setBlock(org, user.uuid, 'blocked', req.claims.sub) : db.asService(tx => tx`delete from public.login_blocks where organization_id = ${org} and account_id = ${user.uuid}`, req.claims.sub))
    await logAction(req, org, user.uuid, blocked ? 'blocked' : 'unblocked')
    return { ok: true }
  })

  /** sessions and second factors of a login */
  app.get('/api/admin/logins/:uuid/security', async req => {
    const org = req.query.org
    await allowed(req, org)
    const user = await managedUser(req, org, req.params.uuid)
    const [sessions, devices] = await Promise.all([authentik.sessionsOf(user.username), authentik.devicesOf(user.pk)])
    return {
      sessions: sessions.length,
      last_used: sessions.map(x => x.last_used).toSorted().at(-1) ?? null,
      devices: devices.map(d => ({ name: d.name, type: d.verbose_name ?? d.type, created: d.created, last_used: d.last_used })),
    }
  })

  app.post('/api/admin/logins/:uuid/sessions/end', async req => {
    const org = req.body?.org
    await adminOnly(req, org)
    const user = await managedUser(req, org, req.params.uuid)
    const sessions = await authentik.sessionsOf(user.username)
    await Promise.all(sessions.map(x => authentik.endSession(x.uuid)))
    await logAction(req, org, user.uuid, 'signed_out', { sessions: sessions.length })
    return { ended: sessions.length }
  })

  app.post('/api/admin/logins/:uuid/mfa/reset', async req => {
    const org = req.body?.org
    await adminOnly(req, org)
    const user = await managedUser(req, org, req.params.uuid)
    const devices = await authentik.devicesOf(user.pk)
    for (const device of devices) {
      await authentik.deleteDevice(device)
    }
    await logAction(req, org, user.uuid, 'mfa_reset', { devices: devices.length })
    return { removed: devices.length }
  })

  app.post('/api/admin/roles', async req => {
    const { org, account_id: accountId, role: roleKey, member } = req.body ?? {}
    await requirePermission(db, req.claims, org, 'org.admin')
    const [role] = await db.asService(tx => tx`select key, name, authentik_group from public.roles
                                                 where organization_id = ${org} and key = ${roleKey}`)
    if (!role?.authentik_group) {
      throw new HttpError(404, 'Diese Rolle gibt es nicht.')
    }
    const user = await managedUser(req, org, accountId)
    if (member) {
      await grantAccess(user)
    }
    await (member ? authentik.addToGroup(role.authentik_group, user.pk) : authentik.removeFromGroup(role.authentik_group, user.pk))
    req.log.info({ org, account: accountId, role: roleKey, member, by: req.claims.sub }, 'role changed')
    await db.logEvent(org, req.claims.sub, member ? 'role.add' : 'role.remove', 'role_members', user.name || user.email,
      { role: role.name, email: user.email }, { account_id: user.uuid })
    return { ok: true }
  })

  /** login state of a person: linked login, or an open invitation */
  app.get('/api/admin/persons/:id/login', async req => {
    const person = await personOrg(req.params.id)
    await requirePermission(db, req.claims, person.organization_id, 'persons.write')
    const [account] = person.account_id
      ? await db.asService(tx => tx`select id, email, name, last_seen_at from public.accounts where id = ${person.account_id}`)
      : []
    const [invitation] = await db.asService(tx => tx`
      select id, email, link, expires_at from public.login_invitations
      where person_id = ${person.id} and accepted_at is null and expires_at > now() order by created_at desc limit 1`)
    return { account: account ?? (person.account_id ? { id: person.account_id } : null), invitation: invitation ?? null }
  })

  /** link to an existing login with this email, or invite (Authentik invitation, emailed if SMTP is set up) */
  app.post('/api/admin/persons/:id/login', async req => {
    const email = String(req.body?.email ?? '').trim().toLowerCase()
    if (!EMAIL.test(email)) {
      throw new HttpError(400, 'Bitte eine gültige E-Mail-Adresse angeben.')
    }
    const person = await personOrg(req.params.id)
    await requirePermission(db, req.claims, person.organization_id, 'persons.write')
    if (person.account_id) {
      throw new HttpError(409, 'Diese Person hat schon einen Login. Löse ihn zuerst.')
    }

    const found = await authentik.userByEmail(email)
    const existing = found ? await linkable(found) : null
    if (existing) {
      await db.asService(async tx => {
        const [other] = await tx`select first_name, last_name from public.persons
                                 where organization_id = ${person.organization_id} and account_id = ${existing.uuid}`
        if (other) {
          throw new HttpError(409, `Dieser Login gehört schon zu ${other.first_name} ${other.last_name}.`)
        }
        await tx`insert into public.accounts (id, email, name) values (${existing.uuid}, ${existing.email}, ${existing.name})
                 on conflict (id) do update set email = excluded.email, name = excluded.name`
        await tx`update public.persons set account_id = ${existing.uuid} where id = ${person.id}`
      }, req.claims.sub)
      await grantAccess(existing)
      req.log.info({ person: person.id, account: existing.uuid, by: req.claims.sub }, 'login linked')
      await db.logEvent(person.organization_id, req.claims.sub, 'login.link', 'logins', `${person.first_name} ${person.last_name}`,
        { email: existing.email }, { person_id: person.id, account_id: existing.uuid })
      return { status: 'linked' }
    }

    // withdraw older invitations of this person first: one open invitation at a time
    const old = await db.asService(tx => tx`delete from public.login_invitations
                                            where person_id = ${person.id} and accepted_at is null returning authentik_invitation`, req.claims.sub)
    await Promise.all(old.map(o => authentik.deleteInvitation(o.authentik_invitation)))

    const name = `${person.first_name} ${person.last_name}`
    const ref = randomUUID()
    const invitation = await authentik.createInvitation({ email, name, ref })
    await db.asService(tx => tx`
      insert into public.login_invitations (id, organization_id, person_id, email, authentik_invitation, link, expires_at, created_by)
      values (${ref}, ${person.organization_id}, ${person.id}, ${email}, ${invitation.pk}, ${invitation.link}, ${invitation.expires}, ${req.claims.sub})`, req.claims.sub)
    const emailed = await sendInvitation({ person, email, name, link: invitation.link, expires: invitation.expires })
    req.log.info({ person: person.id, emailed, by: req.claims.sub }, 'invitation created')
    await db.logEvent(person.organization_id, req.claims.sub, 'login.invite', 'logins', name, { email, emailed }, { person_id: person.id })
    return { status: 'invited', link: invitation.link, expires_at: invitation.expires, emailed }
  })

  // ---- logins of a household: the login acts for the household's children (migration 0037)
  async function householdOrg (id) {
    const [h] = await db.asService(tx => tx`select id, organization_id, name from public.households where id = ${id}`)
    if (!h) {
      throw new HttpError(404, 'Diesen Haushalt gibt es nicht.')
    }
    return h
  }

  /** links an existing login (by e-mail) to a household */
  app.post('/api/admin/households/:id/logins', async req => {
    const email = String(req.body?.email ?? '').trim().toLowerCase()
    if (!EMAIL.test(email)) {
      throw new HttpError(400, 'Bitte eine gültige E-Mail-Adresse angeben.')
    }
    const household = await householdOrg(req.params.id)
    await requirePermission(db, req.claims, household.organization_id, 'persons.write')
    const existing = await linkable(await authentik.userByEmail(email))
    await db.asService(async tx => {
      await tx`insert into public.accounts (id, email, name) values (${existing.uuid}, ${existing.email}, ${existing.name})
               on conflict (id) do update set email = excluded.email, name = excluded.name`
      await tx`insert into public.household_logins (organization_id, household_id, account_id)
               values (${household.organization_id}, ${household.id}, ${existing.uuid}) on conflict do nothing`
    }, req.claims.sub)
    await grantAccess(existing)
    await db.logEvent(household.organization_id, req.claims.sub, 'login.link_household', 'logins', household.name, { email: existing.email },
      { account_id: existing.uuid })
    return { ok: true }
  })

  app.delete('/api/admin/households/:id/logins/:account', async req => {
    const household = await householdOrg(req.params.id)
    await requirePermission(db, req.claims, household.organization_id, 'persons.write')
    const removed = await db.asService(tx => tx`delete from public.household_logins
      where household_id = ${household.id} and account_id = ${req.params.account} returning account_id`, req.claims.sub)
    if (removed.length === 0) {
      throw new HttpError(404, 'Dieser Login ist mit dem Haushalt nicht verknüpft.')
    }
    await db.logEvent(household.organization_id, req.claims.sub, 'login.unlink_household', 'logins', household.name, {},
      { account_id: req.params.account })
    return { ok: true }
  })

  app.delete('/api/admin/persons/:id/login', async req => {
    const person = await personOrg(req.params.id)
    await requirePermission(db, req.claims, person.organization_id, 'persons.write')
    const old = await db.asService(async tx => {
      await tx`update public.persons set account_id = null where id = ${person.id}`
      return tx`delete from public.login_invitations where person_id = ${person.id} and accepted_at is null returning authentik_invitation`
    }, req.claims.sub)
    await Promise.all(old.map(o => authentik.deleteInvitation(o.authentik_invitation)))
    req.log.info({ person: person.id, by: req.claims.sub }, 'login unlinked')
    await db.logEvent(person.organization_id, req.claims.sub, 'login.unlink', 'logins', `${person.first_name} ${person.last_name}`,
      {}, { person_id: person.id })
    return { ok: true }
  })

  /** a login whose person was deleted (#27): the administration has dealt with it (deleted in Authentik, or keeps it) */
  app.delete('/api/admin/logins/:uuid/leftover', async req => {
    const org = req.query.org
    await requirePermission(db, req.claims, org, 'org.admin', 'persons.write')
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(req.params.uuid)) {
      throw new HttpError(400, 'Ungültige Anfrage.')
    }
    const removed = await db.asService(tx => tx`
      delete from public.login_leftovers where organization_id = ${org} and account_id = ${req.params.uuid} returning person_name`, req.claims.sub)
    if (removed.length === 0) {
      throw new HttpError(404, 'Für diesen Login ist nichts offen.')
    }
    await db.logEvent(org, req.claims.sub, 'login.leftover_done', 'logins', removed[0].person_name, {}, { account_id: req.params.uuid })
    return { ok: true }
  })

  /** removes files no row refers to any more (older than a day, so uploads in progress stay) */
  app.post('/api/admin/storage/cleanup', async req => {
    const org = req.body?.org
    await requirePermission(db, req.claims, org, 'org.admin')
    const { removed, bytes } = await cleanupStorage({ db, storageUrl, serviceKey, org })
    req.log.info({ org, removed, bytes, by: req.claims.sub }, 'storage cleaned up')
    await db.logEvent(org, req.claims.sub, 'cleanup', 'storage', `${removed} Dateien`, { removed, bytes })
    return { removed, bytes }
  })

  /** where the files live: the Storage service's backend (local disk, or S3 / the Google Drive gateway) */
  app.get('/api/admin/storage/info', async req => {
    await requirePermission(db, req.claims, req.query.org, 'media.read', 'org.admin')
    return { backend: await storageBackend() }
  })

  /** makes the smaller copies that uploads from before they existed lack (avatars 128 px, photos 1024/480 px) */
  app.post('/api/admin/storage/thumbnails', async req => {
    const org = req.body?.org
    await requirePermission(db, req.claims, org, 'org.admin')
    const limit = 100
    const headers = { authorization: `Bearer ${serviceKey}`, apikey: serviceKey }
    const objects = await db.asService(tx => tx`
      select bucket, name from app.organization_objects(${org}) where bucket in ('avatars', 'gallery')`)
    const todo = []
    for (const [bucket, list] of Map.groupBy(objects, o => o.bucket)) {
      todo.push(...missingVariants(bucket, list.map(o => o.name)).map(m => ({ ...m, bucket })))
    }
    let created = 0
    let failed = 0
    for (const { bucket, name, variant } of todo.slice(0, limit)) {
      try {
        const source = await fetch(`${storageUrl}/object/${bucket}/${encodeURI(name)}`, { headers })
        if (!source.ok) {
          throw new Error(`read ${source.status}`)
        }
        const copy = await makeVariant(Buffer.from(await source.arrayBuffer()), variant)
        const target = await fetch(`${storageUrl}/object/${bucket}/${encodeURI(name.replace(/\.jpg$/i, `${variant.suffix}.jpg`))}`, {
          method: 'POST', headers: { ...headers, 'content-type': 'image/jpeg' }, body: copy,
        })
        if (!target.ok) {
          throw new Error(`write ${target.status}`)
        }
        created++
      } catch (error) {
        failed++
        req.log.warn({ bucket, name, err: String(error) }, 'thumbnail failed')
      }
    }
    req.log.info({ org, created, failed, by: req.claims.sub }, 'thumbnails made')
    if (created > 0 || failed > 0) {
      await db.logEvent(org, req.claims.sub, 'thumbnails', 'storage', `${created} Vorschaubilder`, { created, failed })
    }
    return { created, failed, remaining: Math.max(0, todo.length - limit) }
  })

  async function sendInvitation ({ person, email, name, link, expires }) {
    const mailer = await mailers.forOrg(person.organization_id)
    if (mailer.dryRun) {
      return false
    }
    const sender = (person.settings?.mail_senders ?? [])[0]
    if (!sender) {
      return false
    }
    const until = new Intl.DateTimeFormat('de-DE', { dateStyle: 'long' }).format(expires)
    const subject = `Dein Zugang: ${person.org_name}`
    const text = `Hallo ${person.first_name},\n\nfür dich wurde ein Zugang angelegt. Leg hier dein Passwort fest (bis ${until}):\n\n${link}\n\nGut Pfad!`
    const html = await db.asService(tx => renderMail(tx, {
      organizationId: person.organization_id, subject, bodyHtml: textToHtml(text),
      org: { name: person.org_name, settings: person.settings }, sender: sender.name,
    }))
    try {
      await mailer.sendOne({ from: { name: sender.name, address: sender.address }, to: { name, address: email }, subject, text, html })
    } catch (error) {
      // the invitation exists: the link is shown in the app to hand over, e.g. while the mail server isn't set up yet
      app.log.warn({ err: error.message, person: person.id }, 'invitation mail failed')
      return false
    }
    return true
  }
}
