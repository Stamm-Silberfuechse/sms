-- Applying an organization's configuration (from sms.config.yaml via deploy/sms-admin.py, later
-- also from the setup wizard). Idempotent: running it again with the same input changes nothing.
--
-- Input (one organization):
--   {"slug", "name", "short_name", "settings": {...}, "member_number_start": 1,
--    "roles": [{"key", "name", "color", "permissions": [...]}],
--    "group_kinds": [{"key", "name", "color"}],
--    "fields": {"general": [...], "health": [...], "bank": [...]}   each {"key", "label", "type", "options", "required"}
--    "calendars": [{"key", "name", "description", "google_calendar_id"}],
--    "groups": [{"name", "kind", "color", "calendar", "children": [...]}]}
-- Roles and group kinds missing from the input are deleted (fails if still in use); fields
-- missing from the input are deactivated, so stored values are kept; calendars are kept;
-- groups are only created when the organization has none yet (afterwards they're managed in the app).

create function app.create_groups(org uuid, parent uuid, items jsonb) returns void language plpgsql as $$
declare
  item jsonb;
  pos integer := 0;
  new_id uuid;
begin
  for item in select * from jsonb_array_elements(coalesce(items, '[]'::jsonb)) loop
    insert into public.groups (organization_id, parent_id, kind, name, color, sort, calendar_id)
    values (org, parent, item ->> 'kind', item ->> 'name', item ->> 'color', pos,
            (select id from public.calendars where organization_id = org and key = item ->> 'calendar'))
    returning id into new_id;
    perform app.create_groups(org, new_id, item -> 'children');
    pos := pos + 1;
  end loop;
end $$;

create function app.apply_config(cfg jsonb) returns uuid language plpgsql security definer set search_path = '' as $$
declare
  org uuid;
  sec public.field_section;
begin
  insert into public.organizations (slug, name, short_name, settings, next_member_no)
  values (cfg ->> 'slug', cfg ->> 'name', coalesce(cfg ->> 'short_name', cfg ->> 'name'),
          coalesce(cfg -> 'settings', '{}'), coalesce((cfg ->> 'member_number_start')::integer, 1))
  on conflict (slug) do update set name = excluded.name, short_name = excluded.short_name, settings = excluded.settings,
    next_member_no = greatest(public.organizations.next_member_no, excluded.next_member_no)
  returning id into org;

  -- roles
  insert into public.roles (organization_id, key, name, color, permissions, sort)
  select org, r ->> 'key', r ->> 'name', coalesce(r ->> 'color', 'grey'),
         array(select jsonb_array_elements_text(coalesce(r -> 'permissions', '[]'))), ord::integer
  from jsonb_array_elements(coalesce(cfg -> 'roles', '[]')) with ordinality as t(r, ord)
  on conflict (organization_id, key) do update set name = excluded.name, color = excluded.color,
    permissions = excluded.permissions, sort = excluded.sort;
  delete from public.roles where organization_id = org
    and key not in (select r ->> 'key' from jsonb_array_elements(coalesce(cfg -> 'roles', '[]')) r);

  -- group kinds
  insert into public.group_kinds (organization_id, key, name, color, sort)
  select org, k ->> 'key', k ->> 'name', coalesce(k ->> 'color', 'grey'), ord::integer
  from jsonb_array_elements(coalesce(cfg -> 'group_kinds', '[]')) with ordinality as t(k, ord)
  on conflict (organization_id, key) do update set name = excluded.name, color = excluded.color, sort = excluded.sort;
  delete from public.group_kinds where organization_id = org
    and key not in (select k ->> 'key' from jsonb_array_elements(coalesce(cfg -> 'group_kinds', '[]')) k);

  -- configurable fields per section
  foreach sec in array enum_range(null::public.field_section) loop
    insert into public.field_definitions (organization_id, section, key, label, type, options, required, active, sort)
    select org, sec, f ->> 'key', f ->> 'label', coalesce(f ->> 'type', 'text')::public.field_type,
           coalesce(f -> 'options', '[]'), coalesce((f ->> 'required')::boolean, false), true, ord::integer
    from jsonb_array_elements(coalesce(cfg -> 'fields' -> sec::text, '[]')) with ordinality as t(f, ord)
    on conflict (organization_id, section, key) do update set label = excluded.label, type = excluded.type,
      options = excluded.options, required = excluded.required, active = true, sort = excluded.sort;
    update public.field_definitions set active = false where organization_id = org and section = sec
      and key not in (select f ->> 'key' from jsonb_array_elements(coalesce(cfg -> 'fields' -> sec::text, '[]')) f);
  end loop;

  -- calendars
  insert into public.calendars (organization_id, key, name, description, google_calendar_id, sort)
  select org, c ->> 'key', c ->> 'name', coalesce(c ->> 'description', ''), c ->> 'google_calendar_id', ord::integer
  from jsonb_array_elements(coalesce(cfg -> 'calendars', '[]')) with ordinality as t(c, ord)
  on conflict (organization_id, key) do update set name = excluded.name, description = excluded.description,
    google_calendar_id = excluded.google_calendar_id, sort = excluded.sort;

  -- initial group tree
  if not exists (select 1 from public.groups where organization_id = org) then
    perform app.create_groups(org, null, cfg -> 'groups');
  end if;

  return org;
end $$;

-- for the setup wizard: platform admins only
create function public.apply_org_config(cfg jsonb) returns uuid language plpgsql volatile security definer set search_path = '' as $$
begin
  if not app.is_platform_admin() then
    raise exception 'Nur Plattform-Admins dürfen Organisationen einrichten' using errcode = '42501';
  end if;
  return app.apply_config(cfg);
end $$;

revoke execute on function app.apply_config(jsonb), app.create_groups(uuid, uuid, jsonb) from anon, authenticated, public;
revoke execute on function public.apply_org_config(jsonb) from anon, public;
grant execute on function public.apply_org_config(jsonb) to authenticated;
