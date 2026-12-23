-- Migration 0104: Google Calendar sync, one way SMS → Google (#8).
-- An organization stores the key of a Google service account (encrypted by sms-api, SETTINGS_KEY); each calendar names the Google calendar
-- it is copied to (calendars.google_calendar_id, shared with the service account). sms-api writes the events there and keeps which Google
-- event belongs to which SMS event. Only sms-api (service role) reads or writes the tables below.

alter table public.calendars
  -- with false only title and time go to Google (no place, no description)
  add column google_details boolean not null default true,
  add constraint calendars_google_id check (google_calendar_id is null or google_calendar_id ~ '^[A-Za-z0-9._@#+-]{3,200}$');

create table public.google_calendar_settings (
  organization_id uuid primary key references public.organizations on delete cascade,
  credentials_enc text not null,          -- the service account key (JSON), encrypted by sms-api
  client_email text not null,             -- the address the calendars are shared with
  updated_at timestamptz not null default now(),
  updated_by uuid
);

-- which Google event is the copy of which SMS event (no foreign key: a deleted event still has to be removed at Google)
create table public.google_calendar_links (
  event_id uuid primary key,
  organization_id uuid not null references public.organizations on delete cascade,
  google_calendar_id text not null,
  google_event_id text not null,
  hash text not null,                     -- of what was sent, to skip unchanged events
  synced_at timestamptz not null default now()
);
create index google_calendar_links_org on public.google_calendar_links (organization_id);

-- the last run per calendar, shown under Verwaltung → Organisation → Kalender
create table public.google_calendar_status (
  calendar_id uuid primary key references public.calendars on delete cascade,
  organization_id uuid not null references public.organizations on delete cascade,
  synced_at timestamptz,
  events integer not null default 0,
  error text not null default ''
);

alter table public.google_calendar_settings enable row level security;
alter table public.google_calendar_links enable row level security;
alter table public.google_calendar_status enable row level security;
revoke all on public.google_calendar_settings, public.google_calendar_links, public.google_calendar_status from anon, authenticated;

-- every change of an event, its groups or a calendar asks sms-api for a run of that organization (it waits a few seconds and runs once)
create function app.notify_calendar_sync() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  perform pg_notify('sms_calendar_sync', coalesce(new.organization_id, old.organization_id)::text);
  return null;
end $$;
create trigger calendar_sync after insert or update or delete on public.events
  for each row execute function app.notify_calendar_sync();
create trigger calendar_sync after insert or update or delete on public.event_groups
  for each row execute function app.notify_calendar_sync();
create trigger calendar_sync after insert or update or delete on public.calendars
  for each row execute function app.notify_calendar_sync();

create or replace function app.apply_config(cfg jsonb) returns uuid language plpgsql security definer set search_path = '' as $$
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
  insert into public.calendars (organization_id, key, name, description, google_calendar_id, sort, visibility)
  select org, c ->> 'key', c ->> 'name', coalesce(c ->> 'description', ''), c ->> 'google_calendar_id', ord::integer,
         coalesce(c ->> 'visibility', 'all')
  from jsonb_array_elements(coalesce(cfg -> 'calendars', '[]')) with ordinality as t(c, ord)
  on conflict (organization_id, key) do update set name = excluded.name, description = excluded.description,
    -- a Google calendar linked in the app stays when the configuration names none (#8)
    google_calendar_id = coalesce(excluded.google_calendar_id, public.calendars.google_calendar_id), sort = excluded.sort,
    visibility = excluded.visibility;

  -- awards (Halstücher), when the configuration has them
  if cfg ? 'awards' then
    perform app.apply_awards(org, cfg -> 'awards');
  end if;

  -- initial group tree
  if not exists (select 1 from public.groups where organization_id = org) then
    perform app.create_groups(org, null, cfg -> 'groups');
  end if;

  return org;
end $$;
