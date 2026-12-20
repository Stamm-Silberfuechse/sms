-- "Mein Konto": notification choices that belong to the login (all devices), independent of the device's push
-- switch, and the newsletter opt-out.
--   push        a master switch: no push messages at all
--   feed        no push for live feed posts
--   newsletter  no newsletters (see mail_optouts: newsletters go to addresses, not to logins)
create table public.account_preferences (
  account_id uuid not null,
  key text not null check (key in ('push', 'feed', 'newsletter')),
  enabled boolean not null default true,
  updated_at timestamptz not null default now(),
  primary key (account_id, key)
);
alter table public.account_preferences enable row level security;
create policy own on public.account_preferences for all to authenticated
  using (account_id = auth.uid()) with check (account_id = auth.uid());

-- addresses that don't want newsletters (lower case); the login's own address and those of its household
create table public.mail_optouts (
  organization_id uuid not null references public.organizations on delete cascade,
  email text not null check (email = lower(trim(email))),
  created_at timestamptz not null default now(),
  primary key (organization_id, email)
);
alter table public.mail_optouts enable row level security;
-- no policies: changed through set_newsletter(), read by the recipient query

create function app.my_mail_addresses(org uuid) returns setof text
language sql stable security definer set search_path = '' as $$
  select distinct lower(trim(e)) from (
    select a.email from public.accounts a where a.id = auth.uid()
    union all select p.email from public.persons p where p.organization_id = org and p.id in (select app.actable_person_ids())
    union all select h.email from public.households h where h.organization_id = org and h.id in (select app.my_household_ids())
  ) x(e) where trim(coalesce(e, '')) <> '' $$;
revoke execute on function app.my_mail_addresses(uuid) from anon, authenticated, public;

create function public.newsletter_enabled(org uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select not exists (
    select 1 from public.mail_optouts o
    where o.organization_id = org and o.email = (select lower(trim(a.email)) from public.accounts a where a.id = auth.uid())) $$;

-- the choice covers the login's own address and the addresses of its persons and households
create function public.set_newsletter(org uuid, enabled boolean) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not app.is_member(org) then
    raise exception 'Dafür fehlt dir die Berechtigung.' using errcode = '42501';
  end if;
  if enabled then
    delete from public.mail_optouts where organization_id = org and email in (select app.my_mail_addresses(org));
  else
    insert into public.mail_optouts (organization_id, email)
    select org, a from app.my_mail_addresses(org) a on conflict do nothing;
  end if;
end $$;
revoke execute on function public.newsletter_enabled(uuid), public.set_newsletter(uuid, boolean) from anon, public;
grant execute on function public.newsletter_enabled(uuid), public.set_newsletter(uuid, boolean) to authenticated;

-- newsletters skip opted-out addresses (restated from 0006 with the opt-out filter)
create or replace function app.mail_recipient_rows(mail uuid) returns table (email text, person_id uuid, via text)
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
    and lower(trim(email)) not in (select o.email from public.mail_optouts o where o.organization_id = (select organization_id from m))
  order by lower(trim(email)), via = 'household', via
$$;
