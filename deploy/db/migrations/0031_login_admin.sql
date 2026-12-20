-- Logins managed from the app. Authentik stays the identity provider; what an administrator may do from the
-- app is deliberately limited to what can't take over an Authentik account (approve registrations, roles,
-- sign out, reset second factors) plus this: blocking a login's access to the app.
--   login_blocks  the login can sign in to Authentik but sees nothing in this organization (reason 'blocked'),
--                 or a registration that was turned down ('rejected')
--   login_log     what administrators did to logins

create table public.login_blocks (
  organization_id uuid not null references public.organizations on delete cascade,
  account_id uuid not null,
  reason text not null default 'blocked' check (reason in ('blocked', 'rejected')),
  created_at timestamptz not null default now(),
  by uuid,
  primary key (organization_id, account_id)
);
alter table public.login_blocks enable row level security;
-- no policies: written by sms-api (service role) and read by the functions below

create table public.login_log (
  id bigint generated always as identity primary key,
  organization_id uuid not null references public.organizations on delete cascade,
  account_id uuid not null,
  action text not null,
  details jsonb not null default '{}'::jsonb,
  by uuid,
  at timestamptz not null default now()
);
create index login_log_account on public.login_log (account_id, at desc);
alter table public.login_log enable row level security;
-- no policies: written by sms-api, read through login_history()

create function app.is_blocked(org uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.login_blocks b where b.organization_id = org and b.account_id = auth.uid()) $$;
revoke execute on function app.is_blocked(uuid) from anon, authenticated, public;
grant execute on function app.is_blocked(uuid) to authenticated, service_role;

-- the two places every access rule starts from: roles come from the token, persons from the account link.
-- A blocked login has neither in the organization (platform administrators are never blocked).
create or replace function app.my_roles(org uuid) returns text[] language sql stable security definer set search_path = '' as $$
  select case when app.is_blocked(org) then '{}'::text[] else coalesce(array(
    select jsonb_array_elements_text(auth.jwt() -> 'sms' -> 'roles' -> o.slug)
    from public.organizations o where o.id = org), '{}') end $$;

create or replace function app.my_person_ids() returns setof uuid language sql stable security definer set search_path = '' as $$
  select p.id from public.persons p where p.account_id = auth.uid() and not app.is_blocked(p.organization_id) $$;

create function public.login_history(org uuid, account uuid)
returns table (at timestamptz, action text, details jsonb, by_name text)
language sql stable security definer set search_path = '' as $$
  select l.at, l.action, l.details, coalesce(nullif(a.name, ''), nullif(a.email, ''), 'System')
  from public.login_log l left join public.accounts a on a.id = l.by
  where l.organization_id = org and l.account_id = account
    and (app.can(org, 'org.admin') or app.can(org, 'persons.write'))
  order by l.at desc limit 100 $$;
revoke execute on function public.login_history(uuid, uuid) from anon, public;
grant execute on function public.login_history(uuid, uuid) to authenticated;
