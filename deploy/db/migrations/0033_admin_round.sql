-- 1. The file overview (Verwaltung → Dateien) failed as soon as there were files: nested aggregates.
-- 2. Halstücher are awarded at chosen events only (events.awards_enabled).
-- 3. Attendance is for the leaders: attendance.read (Stammesführung, Führungsrunde; Administration has all) and the
--    leaders of the person's or the event's groups. Members, families and registrations.* alone no longer read it.
-- 4. Color palette of an organization (light and dark value); color fields store "pal-<key>", which the app
--    registers as a theme color. Calendars get a color too.
-- 5. Activity log: every change in the organization's tables (who, when, what), plus actions of sms-api and
--    sign-ins. For org.admin only, kept for a year.

-- ---------------------------------------------------------------------------------------------
-- 1. File overview
-- ---------------------------------------------------------------------------------------------
create or replace function public.storage_overview(org uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not app.can(org, 'org.admin') then
    raise exception 'Dafür fehlt dir die Berechtigung.' using errcode = '42501';
  end if;
  return coalesce((
    select jsonb_agg(to_jsonb(b) order by b.bucket)
    from (
      select bucket, count(*) as files, sum(size) as bytes,
             count(*) filter (where orphan) as orphans, coalesce(sum(size) filter (where orphan), 0) as orphan_bytes,
             -- only orphans older than a day are removed (uploads in progress are young orphans)
             count(*) filter (where orphan and created_at < now() - interval '1 day') as removable
      from app.organization_objects(org) group by bucket
    ) b), '[]'::jsonb);
end $$;

-- ---------------------------------------------------------------------------------------------
-- 2. Events where Halstücher are awarded
-- ---------------------------------------------------------------------------------------------
alter table public.events add column awards_enabled boolean not null default false;
update public.events e set awards_enabled = true where exists (select 1 from public.person_awards a where a.event_id = e.id);

-- ---------------------------------------------------------------------------------------------
-- 3. Attendance only for leaders
-- ---------------------------------------------------------------------------------------------
create or replace function app.permission_keys() returns text[] language sql immutable as $$
  select array[
    'all', 'org.admin',
    'persons.read', 'persons.write',
    'health.read', 'health.write',
    'bank.read', 'bank.write',
    'groups.read', 'groups.write',
    'events.write',
    'registrations.read', 'registrations.write',
    'attendance.read',
    'awards.read', 'awards.write',
    'faces.read', 'faces.write',
    'mails.read', 'mails.write', 'mails.approve',
    'galleries.write',
    'fundsachen.write',
    'feed.write',
    'media.read',
    'log.read'
  ]::text[] $$;

-- leading one of the event's groups (the group-leader half of app.manages_registrations)
create function app.leads_event(event uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.event_groups where event_id = event and group_id in (select app.led_group_ids())) $$;

-- read: attendance.read, leaders of the person's groups or of the event's groups (not registrations.write/read alone,
-- e.g. the Kassenwart); write: who may read it and organizes the event
drop policy read on public.event_attendance;
create policy read on public.event_attendance for select to authenticated
  using (app.can(organization_id, 'attendance.read') or app.leads_person(person_id) or app.leads_event(event_id));
drop policy write on public.event_attendance;
create policy write on public.event_attendance for all to authenticated
  using (app.leads_event(event_id) or (app.can(organization_id, 'attendance.read') and app.manages_registrations(organization_id, event_id)))
  with check (app.leads_event(event_id) or (app.can(organization_id, 'attendance.read') and app.manages_registrations(organization_id, event_id)));
grant execute on function app.leads_event(uuid) to authenticated, service_role;

-- ---------------------------------------------------------------------------------------------
-- 4. Colors
-- ---------------------------------------------------------------------------------------------
create table public.organization_colors (
  organization_id uuid not null references public.organizations on delete cascade,
  key text not null check (key ~ '^[a-z0-9][a-z0-9-]{0,39}$'),
  name text not null check (length(trim(name)) between 1 and 60),
  light text not null check (light ~ '^#[0-9a-fA-F]{6}$'),
  dark text check (dark ~ '^#[0-9a-fA-F]{6}$'),  -- null: the app derives one from the light value
  sort integer not null default 0,
  primary key (organization_id, key)
);
alter table public.organization_colors enable row level security;
create policy read on public.organization_colors for select to authenticated using (app.is_member(organization_id));
create policy write on public.organization_colors for all to authenticated
  using (app.can(organization_id, 'org.admin')) with check (app.can(organization_id, 'org.admin'));

alter table public.calendars add column color text;

-- the colors of the configuration (colors: [{key, name, light, dark}]); colors added in the app stay
create function app.apply_colors(org uuid, colors jsonb) returns void language sql security definer set search_path = '' as $$
  insert into public.organization_colors (organization_id, key, name, light, dark, sort)
  select org, c ->> 'key', c ->> 'name', c ->> 'light', c ->> 'dark', ord::integer
  from jsonb_array_elements(coalesce(colors, '[]')) with ordinality as t(c, ord)
  on conflict (organization_id, key) do update set name = excluded.name, light = excluded.light, dark = excluded.dark,
    sort = excluded.sort $$;
revoke execute on function app.apply_colors(uuid, jsonb) from anon, authenticated, public;

-- every organization starts with the colors used so far (Material colors; the dark values are lighter so they
-- stay readable on a dark background), and the stored color names become references to them
do $$
declare
  seed jsonb := '[
    {"key": "red", "name": "Rot", "light": "#F44336", "dark": "#EF5350"},
    {"key": "red-darken-4", "name": "Dunkelrot", "light": "#B71C1C", "dark": "#E57373"},
    {"key": "orange", "name": "Orange", "light": "#FF9800", "dark": "#FFA726"},
    {"key": "amber", "name": "Gelb", "light": "#FFC107", "dark": "#FFCA28"},
    {"key": "green", "name": "Grün", "light": "#4CAF50", "dark": "#66BB6A"},
    {"key": "green-darken-2", "name": "Dunkelgrün", "light": "#388E3C", "dark": "#81C784"},
    {"key": "teal", "name": "Petrol", "light": "#009688", "dark": "#4DB6AC"},
    {"key": "light-blue", "name": "Hellblau", "light": "#03A9F4", "dark": "#4FC3F7"},
    {"key": "blue", "name": "Blau", "light": "#2196F3", "dark": "#64B5F6"},
    {"key": "blue-darken-4", "name": "Dunkelblau", "light": "#0D47A1", "dark": "#64B5F6"},
    {"key": "indigo", "name": "Indigo", "light": "#3F51B5", "dark": "#7986CB"},
    {"key": "purple", "name": "Lila", "light": "#9C27B0", "dark": "#BA68C8"},
    {"key": "brown", "name": "Braun", "light": "#795548", "dark": "#A1887F"},
    {"key": "blue-grey", "name": "Grau", "light": "#607D8B", "dark": "#90A4AE"}
  ]';
  keys text[];
  o record;
begin
  select array_agg(c ->> 'key') into keys from jsonb_array_elements(seed) c;
  for o in select id from public.organizations loop
    perform app.apply_colors(o.id, seed);
  end loop;
  update public.roles set color = 'pal-' || color where color = any (keys);
  update public.group_kinds set color = 'pal-' || color where color = any (keys);
  update public.groups set color = 'pal-' || color where color = any (keys);
  update public.award_tracks set color = 'pal-' || color where color = any (keys);
  update public.award_stages set badge_color = 'pal-' || badge_color where badge_color = any (keys);
end $$;

-- ---------------------------------------------------------------------------------------------
-- 5. Activity log
-- ---------------------------------------------------------------------------------------------
create table public.activity_log (
  id bigint generated always as identity primary key,
  organization_id uuid not null references public.organizations on delete cascade,
  at timestamptz not null default now(),
  by uuid,                    -- the login; null = system (migrations, provisioning, import)
  via text not null check (via in ('app', 'server', 'system')),
  action text not null,       -- insert | update | delete, or a named action (sign_in, role.add, mail.send, ...)
  area text not null,         -- table name, or the API area (logins, roles, storage, mails, account)
  row_id text,
  label text not null default '',
  refs jsonb not null default '{}'::jsonb,     -- {"person_id": ..., "event_id": ...} for links
  changes jsonb not null default '{}'::jsonb   -- {"<field>": {"old": ..., "new": ...}} or details of an action
);
create index activity_log_org_at on public.activity_log (organization_id, at desc, id desc);
create index activity_log_by on public.activity_log (by, at desc);
alter table public.activity_log enable row level security;
-- no policies: written by triggers and sms-api, read through activity_entries()

-- who acts: the login of the request, or the login sms-api acts for (claims.actor)
create function app.actor() returns uuid language sql stable set search_path = '' as $$
  select coalesce(auth.uid(), (nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'actor')::uuid) $$;

create function app.actor_via() returns text language sql stable set search_path = '' as $$
  select case coalesce(nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'role', '')
    when 'authenticated' then 'app' when 'service_role' then 'server' else 'system' end $$;

create function app.log_activity() returns trigger language plpgsql security definer set search_path = '' as $$
declare
  old_row jsonb := case when tg_op <> 'INSERT' then to_jsonb(old) end;
  new_row jsonb := case when tg_op <> 'DELETE' then to_jsonb(new) end;
  r jsonb := coalesce(new_row, old_row);
  diff jsonb := '{}'::jsonb;
  refs jsonb := '{}'::jsonb;
  key text;
  label text;
  org uuid;
  skip text[] := array['updated_at', 'updated_by', 'created_at', 'created_by', 'organization_id', 'search', 'like_count'];
begin
  -- maintenance that must not show up (the e2e cleanup): set app.skip_activity = 'on' for the session
  if current_setting('app.skip_activity', true) = 'on' then
    return null;
  end if;
  for key in select jsonb_object_keys(coalesce(new_row, '{}'::jsonb) || coalesce(old_row, '{}'::jsonb)) loop
    continue when key = any (skip);
    if (old_row -> key) is distinct from (new_row -> key) then
      diff := diff || jsonb_build_object(key, jsonb_build_object('old', old_row -> key, 'new', new_row -> key));
    end if;
  end loop;
  if tg_op = 'UPDATE' and diff = '{}'::jsonb then
    return null;
  end if;
  org := case when tg_table_name = 'organizations' then (r ->> 'id')::uuid else (r ->> 'organization_id')::uuid end;
  if org is null or not exists (select 1 from public.organizations where id = org) then
    return null;  -- the organization itself is being deleted
  end if;

  -- links to what the row is about, and a readable label
  foreach key in array array['person_id', 'event_id', 'group_id', 'household_id', 'gallery_id', 'photo_id', 'mail_id', 'post_id', 'calendar_id'] loop
    if r ? key and r ->> key is not null then
      refs := refs || jsonb_build_object(key, r ->> key);
    end if;
  end loop;
  label := coalesce(
    nullif(trim(coalesce(r ->> 'first_name', '') || ' ' || coalesce(r ->> 'last_name', '')), ''),
    nullif(r ->> 'title', ''), nullif(r ->> 'subject', ''), nullif(r ->> 'name', ''), nullif(r ->> 'label', ''),
    nullif(r ->> 'email', ''), '');
  if refs ? 'person_id' then
    label := concat_ws(' · ', nullif(label, ''), (select p.first_name || ' ' || p.last_name from public.persons p where p.id = (refs ->> 'person_id')::uuid));
  end if;
  if refs ? 'event_id' then
    label := concat_ws(' · ', nullif(label, ''), (select e.title from public.events e where e.id = (refs ->> 'event_id')::uuid));
  end if;
  if refs ? 'group_id' then
    label := concat_ws(' · ', nullif(label, ''), (select g.name from public.groups g where g.id = (refs ->> 'group_id')::uuid));
  end if;
  if refs ? 'household_id' then
    label := concat_ws(' · ', nullif(label, ''), (select h.name from public.households h where h.id = (refs ->> 'household_id')::uuid));
  end if;
  if refs ? 'gallery_id' and tg_table_name <> 'gallery_photos' then
    label := concat_ws(' · ', nullif(label, ''), (select g.title from public.galleries g where g.id = (refs ->> 'gallery_id')::uuid));
  end if;

  insert into public.activity_log (organization_id, by, via, action, area, row_id, label, refs, changes)
  values (org, app.actor(), app.actor_via(), lower(tg_op), tg_table_name, r ->> 'id', coalesce(label, ''), refs,
          case when tg_op = 'INSERT' then (select coalesce(jsonb_object_agg(k, jsonb_build_object('new', x -> 'new')), '{}')
                                           from jsonb_each(diff) d(k, x) where x -> 'new' not in ('null', '""', '[]', '{}'))
               when tg_op = 'DELETE' then (select coalesce(jsonb_object_agg(k, jsonb_build_object('old', x -> 'old')), '{}')
                                           from jsonb_each(diff) d(k, x) where x -> 'old' not in ('null', '""', '[]', '{}'))
               else diff end);
  return null;
end $$;

do $$
declare
  t text;
begin
  foreach t in array array[
    'organizations', 'roles', 'group_kinds', 'field_definitions', 'award_tracks', 'award_stages', 'organization_colors',
    'calendars', 'calendar_groups', 'chronik_mottos', 'mail_templates',
    'persons', 'person_details', 'emergency_contacts', 'households', 'household_members', 'person_awards',
    'groups', 'group_memberships',
    'events', 'event_series', 'event_groups', 'event_attendance', 'event_registrations', 'registration_submissions',
    'event_posts', 'post_likes',
    'galleries', 'gallery_photos', 'photo_faces',
    'mails', 'mail_recipient_groups', 'mail_optouts',
    'fundsachen', 'fundsache_events',
    'login_invitations', 'login_blocks'
  ] loop
    execute format('create trigger zz_activity after insert or update or delete on public.%I for each row execute function app.log_activity()', t);
  end loop;
end $$;

-- a named action (sms-api, or the app's sign-in)
create function app.log_event(org uuid, actor uuid, action text, area text, label text, details jsonb default '{}', refs jsonb default '{}')
returns void language sql security definer set search_path = '' as $$
  insert into public.activity_log (organization_id, by, via, action, area, label, changes, refs)
  values (org, actor, app.actor_via(), action, area, coalesce(label, ''), coalesce(details, '{}'), coalesce(refs, '{}')) $$;
revoke execute on function app.log_event(uuid, uuid, text, text, text, jsonb, jsonb) from anon, authenticated, public;
grant execute on function app.log_event(uuid, uuid, text, text, text, jsonb, jsonb) to service_role;

-- the app reports a sign-in once per login; old entries go at the same time
create function public.log_sign_in(org uuid) returns void language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null or not app.is_member(org) then
    return;
  end if;
  perform app.log_event(org, auth.uid(), 'sign_in', 'account',
    coalesce((select nullif(a.name, '') from public.accounts a where a.id = auth.uid()), ''));
  delete from public.activity_log where organization_id = org and at < now() - interval '365 days';
end $$;
revoke execute on function public.log_sign_in(uuid) from anon, public;
grant execute on function public.log_sign_in(uuid) to authenticated;

-- the log for the page Verwaltung → Protokoll, newest first; login_log (approvals, blocks, ...) is part of it
create function public.activity_entries(
  org uuid, areas text[] default null, actor uuid default null, actions text[] default null, q text default null,
  since timestamptz default null, until timestamptz default null, lim integer default 50, skip integer default 0)
returns table (id text, at timestamptz, by uuid, by_name text, via text, action text, area text, row_id text, label text,
               refs jsonb, changes jsonb, total bigint)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not app.can(org, 'log.read') then
    raise exception 'Dafür fehlt dir die Berechtigung.' using errcode = '42501';
  end if;
  lim := least(greatest(coalesce(lim, 50), 1), 500);
  return query
    with entries as (
      select 'a' || l.id as id, l.at, l.by, l.via, l.action, l.area, l.row_id, l.label, l.refs, l.changes
      from public.activity_log l where l.organization_id = org
      union all
      select 'l' || l.id, l.at, l.by, 'server', 'login.' || l.action, 'logins', l.account_id::text,
             coalesce(nullif(t.name, ''), nullif(t.email, ''), l.details ->> 'email', ''), jsonb_build_object('account_id', l.account_id), l.details
      from public.login_log l left join public.accounts t on t.id = l.account_id where l.organization_id = org
    )
    select e.id, e.at, e.by, coalesce(nullif(a.name, ''), nullif(a.email, ''), case when e.by is null then 'System' else 'Unbekannt' end),
           e.via, e.action, e.area, e.row_id, e.label, e.refs, e.changes, count(*) over ()
    from entries e left join public.accounts a on a.id = e.by
    where (areas is null or e.area = any (areas))
      and (actor is null or e.by = actor)
      and (actions is null or e.action = any (actions) or split_part(e.action, '.', 1) = any (actions))
      and (since is null or e.at >= since)
      and (until is null or e.at < until)
      and (q is null or q = '' or e.label ilike '%' || q || '%' or e.changes::text ilike '%' || q || '%')
    order by e.at desc, e.id desc
    limit lim offset greatest(coalesce(skip, 0), 0);
end $$;
revoke execute on function public.activity_entries(uuid, text[], uuid, text[], text, timestamptz, timestamptz, integer, integer) from anon, public;
grant execute on function public.activity_entries(uuid, text[], uuid, text[], text, timestamptz, timestamptz, integer, integer) to authenticated;

-- who appears in the log (for the filter)
create function public.activity_actors(org uuid) returns table (id uuid, name text)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not app.can(org, 'log.read') then
    raise exception 'Dafür fehlt dir die Berechtigung.' using errcode = '42501';
  end if;
  return query
    select a.id, coalesce(nullif(a.name, ''), a.email) from public.accounts a
    where a.id in (select l.by from public.activity_log l where l.organization_id = org
                   union select l.by from public.login_log l where l.organization_id = org)
    order by 2;
end $$;
revoke execute on function public.activity_actors(uuid) from anon, public;
grant execute on function public.activity_actors(uuid) to authenticated;
