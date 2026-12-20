-- Who a newsletter goes to. Used by the app (preview: how many, who) and by the sending service,
-- so both always agree.
--   members (active, applicant, paused) of the recipient groups and all their subgroups, with an email
--   + if include_guardians: the guardians of those members, and their households' email
--   + extra_recipients
-- Every address once (case-insensitive), invalid ones dropped.

create function app.mail_recipient_rows(mail uuid) returns table (email text, person_id uuid, via text)
language sql stable security definer set search_path = '' as $$
  with recursive m as (
    select * from public.mails where id = mail
  ), g as (
    select group_id as id from public.mail_recipient_groups where mail_id = mail
    union
    select c.id from public.groups c join g on c.parent_id = g.id
  ), members as (
    select distinct gm.person_id from public.group_memberships gm
    join g on g.id = gm.group_id
    join public.persons p on p.id = gm.person_id and p.status in ('active', 'applicant', 'paused')
  ), kid_households as (
    select hm.household_id from public.household_members hm
    join members on members.person_id = hm.person_id
    where hm.role = 'child' and (select include_guardians from m)
  ), candidates as (
    select p.email, p.id, 'self' as via from public.persons p join members on members.person_id = p.id
    union all
    select gp.email, gp.id, 'guardian' from public.household_members gh
    join kid_households k on k.household_id = gh.household_id
    join public.persons gp on gp.id = gh.person_id
    where gh.role = 'guardian'
    union all
    select h.email, null, 'household' from public.households h join kid_households k on k.household_id = h.id
    union all
    select unnest(m.extra_recipients), null, 'extra' from m
  )
  select distinct on (lower(trim(email))) lower(trim(email)), id, via
  from candidates
  where trim(coalesce(email, '')) ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$'
  order by lower(trim(email)), via = 'household', via
$$;

-- preview for the app: newsletter writers and approvers of the mail's organization
create function public.mail_recipients(mail uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  org uuid;
begin
  select organization_id into org from public.mails where id = mail;
  if org is null or not (app.can(org, 'mails.write') or app.can(org, 'mails.approve')) then
    raise exception 'Dafür fehlt dir die Berechtigung.' using errcode = '42501';
  end if;
  return jsonb_build_object(
    'count', (select count(*) from app.mail_recipient_rows(mail)),
    'by', coalesce((select jsonb_object_agg(via, n) from (select via, count(*) n from app.mail_recipient_rows(mail) group by via) x), '{}'),
    'emails', coalesce((select jsonb_agg(email order by email) from app.mail_recipient_rows(mail)), '[]'));
end $$;

revoke execute on function app.mail_recipient_rows(uuid) from anon, authenticated, public;
grant execute on function app.mail_recipient_rows(uuid) to service_role;
revoke execute on function public.mail_recipients(uuid) from anon, public;
grant execute on function public.mail_recipients(uuid) to authenticated;
