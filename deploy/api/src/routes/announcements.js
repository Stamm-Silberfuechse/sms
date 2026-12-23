// Announcements (#224):
//   POST /api/announcements/:id/push?org=   sends the announcement as a push to the chosen groups (none = everybody), once
// Recipients: logins of the members of the groups and their subgroups, of the guardians and household logins of their children,
// and of the leaders of the groups or of a group above (the same audience that sees the announcement, see app.announcement_visible).
import { HttpError, requirePermission } from '../errors.js'

const MAX_BODY = 120

/** plain text of the rich text, shortened for the notification */
export function plainText (html) {
  const text = String(html ?? '').replaceAll(/<[^>]*>/g, ' ').replaceAll('&nbsp;', ' ').replaceAll('&amp;', '&').replaceAll(/\s+/g, ' ').trim()
  return text.length > MAX_BODY ? `${text.slice(0, MAX_BODY - 1)}…` : text
}

/** account ids that belong to the audience; groupIds empty = everybody in the organization */
export async function audienceAccounts (db, org, groupIds) {
  const rows = await db.asService(tx => tx`
    with recursive sub as (
      select id from public.groups where id = any(${groupIds}::uuid[])
      union
      select g.id from public.groups g join sub on g.parent_id = sub.id),
    above as (
      select id, parent_id from public.groups where id = any(${groupIds}::uuid[])
      union
      select g.id, g.parent_id from public.groups g join above a on g.id = a.parent_id),
    people as (
      select p.id as person_id, p.account_id from public.persons p
      where p.organization_id = ${org} and ${groupIds.length === 0}
      union
      select p.id, p.account_id from public.group_memberships m join public.persons p on p.id = m.person_id
      where m.group_id in (select id from sub)
      union
      select p.id, p.account_id from public.group_memberships m join public.persons p on p.id = m.person_id
      where m.function = 'leader' and m.group_id in (select id from above)),
    households as (
      select hm.household_id from public.household_members hm
      where hm.role = 'child' and (${groupIds.length === 0} or hm.person_id in (select person_id from people))),
    accounts as (
      select account_id from people where account_id is not null
      union
      select p.account_id from public.household_members g join public.persons p on p.id = g.person_id
      where g.role = 'guardian' and g.household_id in (select household_id from households) and p.account_id is not null
      union
      select l.account_id from public.household_logins l where l.household_id in (select household_id from households))
    select a.account_id::text as id from accounts a
    where not exists (select 1 from public.login_blocks b where b.organization_id = ${org} and b.account_id = a.account_id)`)
  return rows.map(r => r.id)
}

export default async function announcements (app, { db, push }) {
  app.post('/api/announcements/:id/push', async req => {
    const org = req.query.org
    await requirePermission(db, req.claims, org, 'announcements.write')
    const [a] = await db.asService(tx => tx`
      select a.id, a.title, a.body_html, a.pushed_at, a.visible_from <= now() as visible,
             coalesce(array_agg(g.group_id) filter (where g.group_id is not null), '{}') as groups
      from public.announcements a left join public.announcement_groups g on g.announcement_id = a.id
      where a.id = ${req.params.id} and a.organization_id = ${org} group by a.id`)
    if (!a) {
      throw new HttpError(404, 'Diese Ankündigung gibt es nicht.')
    }
    if (a.pushed_at) {
      throw new HttpError(409, 'Diese Ankündigung wurde schon als Push gesendet.')
    }
    if (!a.visible) {
      throw new HttpError(400, 'Die Ankündigung ist noch nicht sichtbar. Ein Push geht erst, wenn sie sichtbar ist.')
    }
    const claimed = await db.asService(tx => tx`update public.announcements set pushed_at = now() where id = ${a.id} and pushed_at is null returning id`)
    if (claimed.length === 0) {
      throw new HttpError(409, 'Diese Ankündigung wurde schon als Push gesendet.')
    }
    const recipients = (await audienceAccounts(db, org, a.groups)).filter(id => id !== req.claims.sub)
    // one notification each; push and mail as each login chose for announcements (Mein Konto)
    const sent = await push.sendToAccounts(recipients, { title: a.title, body: plainText(a.body_html) || 'Neue Ankündigung', url: '/', topic: 'announcement' }, 'announcement', { org })
    req.log.info({ announcement: a.id, recipients: recipients.length, sent }, 'announcement pushed')
    return { recipients: recipients.length, sent }
  })
}
