-- Migration 0101: the "Rollentausch" check once per request instead of once per row (#38).
-- app.view_as_key() is called for every row a policy looks at (via app.my_roles / app.can); with a swap active it checked
-- whether the login is an administrator of any organization each time, which made reading persons as "member" take
-- seconds. The answer only depends on the token and the headers, so it is kept for the rest of the transaction, keyed
-- by them (tests that switch claims inside one transaction get a fresh answer).
create or replace function app.view_as_key() returns text language plpgsql stable security definer set search_path = '' as $$
declare
  h text := coalesce(current_setting('request.headers', true), '');
  c text := coalesce(current_setting('request.jwt.claims', true), '');
  k text;
  v text;
begin
  -- almost every request has neither: nothing to parse
  if h not like '%x-sms-view-as%' and c not like '%view_as%' then
    return null;
  end if;
  k := md5(h || '|' || c);
  if current_setting('sms.view_as_for', true) = k then
    return nullif(current_setting('sms.view_as', true), '');
  end if;
  v := coalesce(
    case when h like '%x-sms-view-as%' then nullif(h::jsonb ->> 'x-sms-view-as', '') end,
    case when c like '%view_as%' then nullif(c::jsonb ->> 'view_as', '') end);
  if v is not null and not (app.real_admin() or exists (select 1 from public.organizations o where app.real_org_admin(o.id))) then
    v := null;
  end if;
  perform set_config('sms.view_as', coalesce(v, ''), true), set_config('sms.view_as_for', k, true);
  return v;
end $$;

-- the roles while a swap is active: the same for every row of the request, so worked out once per organization
create or replace function app.my_roles(org uuid) returns text[] language plpgsql stable security definer set search_path = '' as $$
declare
  swap text := app.view_as_key();
  done jsonb;
  roles text[];
begin
  if swap is null then
    return app.real_roles(org);
  end if;
  done := case when current_setting('sms.view_as_roles_for', true) = current_setting('sms.view_as_for', true)
               then nullif(current_setting('sms.view_as_roles', true), '')::jsonb end;
  if done ? org::text then
    return array(select jsonb_array_elements_text(done -> org::text));
  end if;
  roles := case
    when not app.real_org_admin(org) then app.real_roles(org)
    when swap = 'member' then '{}'::text[]
    else coalesce(array(select r.key from public.roles r
                        where r.organization_id = org and r.key = swap and app.view_as_allowed(org, r.permissions)), '{}') end;
  perform set_config('sms.view_as_roles', (coalesce(done, '{}') || jsonb_build_object(org::text, to_jsonb(roles)))::text, true),
          set_config('sms.view_as_roles_for', current_setting('sms.view_as_for', true), true);
  return roles;
end $$;
