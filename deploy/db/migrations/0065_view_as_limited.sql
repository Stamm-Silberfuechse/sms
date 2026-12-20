-- "Ansehen als" only narrows (#230, audit finding SMS-SEC-003). Migration 0060 let every login with org.admin look at the app as any
-- role, including the administrator role: a Stammesführung (org.admin, no "all") could give itself "all" and see bank data.
-- Now the chosen role may only have permissions the login really has. A real administrator ("all" or a platform admin) may still
-- look at any role. The list the app offers follows the same rule.
create function app.view_as_allowed(org uuid, perms text[]) returns boolean language sql stable security definer set search_path = '' as $$
  select app.real_admin() or app.expand_permissions(perms) <@ coalesce((
    select app.expand_permissions(array_agg(p)) from public.roles r, unnest(r.permissions) p
    where r.organization_id = org and r.key = any (app.real_roles(org))), '{}'::text[]) $$;

create or replace function app.my_roles(org uuid) returns text[] language sql stable security definer set search_path = '' as $$
  select case
    when app.view_as_key() is not null and app.real_org_admin(org) then
      case when app.view_as_key() = 'member' then '{}'::text[]
           else coalesce(array(select r.key from public.roles r
                               where r.organization_id = org and r.key = app.view_as_key()
                                 and app.view_as_allowed(org, r.permissions)), '{}') end
    else app.real_roles(org) end $$;

create or replace function public.view_as_info() returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'allowed', app.real_admin() or exists (select 1 from public.organizations o where app.real_org_admin(o.id)),
    'current', app.view_as_key(),
    'options', coalesce((
      select jsonb_agg(jsonb_build_object('key', x.key, 'name', x.name) order by x.name)
      from (select distinct on (r.key) r.key, r.name from public.roles r
            where app.real_org_admin(r.organization_id) and not ('all' = any (r.permissions))
              and app.view_as_allowed(r.organization_id, r.permissions)
            order by r.key, r.name) x), '[]'::jsonb)) $$;
