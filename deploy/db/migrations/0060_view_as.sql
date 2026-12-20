-- Migration 0060: "Rollentausch" (#191). An administrator may look at the app as another role (or as a plain member) for a while.
-- The request says so with the header x-sms-view-as (PostgREST) or the claim view_as (sms-api passes it on): the value is a
-- role key, or "member". Only a real administrator is believed; for everybody else the header does nothing. While it is
-- active the whole access system sees the chosen role only: no administrator rights, no leading of groups. Membership
-- of the organization stays (the app still has to open).
-- Since #230 (migration 0065) a role is only offered if it has no more rights than the administrator's own, and the start of a swap is logged (0092).

-- what the token really says
create function app.real_admin() returns boolean language sql stable as $$
  select coalesce((auth.jwt() -> 'sms' ->> 'admin')::boolean, false) $$;

create function app.real_roles(org uuid) returns text[] language sql stable security definer set search_path = '' as $$
  select case when app.is_blocked(org) then '{}'::text[] else coalesce(array(
    select jsonb_array_elements_text(auth.jwt() -> 'sms' -> 'roles' -> o.slug)
    from public.organizations o where o.id = org), '{}') end $$;

-- administrator of the organization for real (platform administrator, or a role with org.admin)
create function app.real_org_admin(org uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select app.real_admin() or exists (
    select 1 from public.roles r
    where r.organization_id = org and r.key = any (app.real_roles(org))
      and 'org.admin' = any (app.expand_permissions(r.permissions))) $$;

-- the role asked for, if the login may ask for it
create function app.view_as_key() returns text language plpgsql stable security definer set search_path = '' as $$
declare
  h text := coalesce(current_setting('request.headers', true), '');
  c text := coalesce(current_setting('request.jwt.claims', true), '');
  v text;
begin
  -- almost every request has neither: nothing to parse
  if h not like '%x-sms-view-as%' and c not like '%view_as%' then
    return null;
  end if;
  v := coalesce(
    case when h like '%x-sms-view-as%' then nullif(h::jsonb ->> 'x-sms-view-as', '') end,
    case when c like '%view_as%' then nullif(c::jsonb ->> 'view_as', '') end);
  if v is null then
    return null;
  end if;
  if app.real_admin() or exists (select 1 from public.organizations o where app.real_org_admin(o.id)) then
    return v;
  end if;
  return null;
end $$;

create or replace function app.is_platform_admin() returns boolean language sql stable as $$
  select app.real_admin() and app.view_as_key() is null $$;

create or replace function app.my_roles(org uuid) returns text[] language sql stable security definer set search_path = '' as $$
  select case
    when app.view_as_key() is not null and app.real_org_admin(org) then
      case when app.view_as_key() = 'member' then '{}'::text[]
           else coalesce(array(select r.key from public.roles r where r.organization_id = org and r.key = app.view_as_key()), '{}') end
    else app.real_roles(org) end $$;

create or replace function app.is_member(org uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select app.real_admin()
      or cardinality(app.real_roles(org)) > 0
      or exists (select 1 from public.persons
                 where organization_id = org and id in (select app.actable_person_ids())) $$;

create or replace function app.led_group_ids() returns setof uuid language sql stable security definer set search_path = '' as $$
  with recursive led as (
    select group_id as id from public.group_memberships
    where function = 'leader' and person_id in (select app.my_person_ids()) and app.view_as_key() is null
    union
    select g.id from public.groups g join led on g.parent_id = led.id)
  select id from led $$;

-- what the app needs for its switch: may this login swap, as what is it looking now, and what could it choose
create function public.view_as_info() returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'allowed', app.real_admin() or exists (select 1 from public.organizations o where app.real_org_admin(o.id)),
    'current', app.view_as_key(),
    'options', coalesce((
      select jsonb_agg(jsonb_build_object('key', x.key, 'name', x.name) order by x.name)
      from (select distinct on (r.key) r.key, r.name from public.roles r
            where app.real_org_admin(r.organization_id) and not ('all' = any (r.permissions))
            order by r.key, r.name) x), '[]'::jsonb)) $$;
revoke execute on function public.view_as_info() from anon, public;
grant execute on function public.view_as_info() to authenticated;
