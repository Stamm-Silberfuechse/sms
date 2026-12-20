-- 1. Awards ("Halstücher"): an organization configures tracks (a neckerchief in its color) with
--    stages (each with a badge color), e.g. the orange Halstuch with Jungwolf, Sternwolf, Stammwolf.
--    A person gets a stage on a date, optionally at an event. Leaders of a person's groups and
--    awards.write award; the person, their family and awards.read see them.
-- 2. Attendance of events without registration (e.g. group meetings): who was there, recorded by
--    whoever organizes the event's registrations (registrations.write or leading one of its groups).
--    Events with registration keep attendance on the registration (event_registrations.attended).

-- ---------------------------------------------------------------------------------------------
-- 1. Awards
-- ---------------------------------------------------------------------------------------------
create table public.award_tracks (
  organization_id uuid not null references public.organizations on delete cascade,
  key text not null check (key ~ '^[a-z0-9_]{1,40}$'),
  name text not null,
  color text not null default 'grey',  -- color of the neckerchief
  sort integer not null default 0,
  primary key (organization_id, key)
);

create table public.award_stages (
  organization_id uuid not null,
  key text not null check (key ~ '^[a-z0-9_]{1,40}$'),
  track text not null,
  name text not null,
  badge_color text not null default 'grey',
  sort integer not null default 0,
  primary key (organization_id, key),
  foreign key (organization_id, track) references public.award_tracks (organization_id, key) on update cascade on delete cascade
);

create table public.person_awards (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  person_id uuid not null,
  stage text not null,
  awarded_on date not null,
  event_id uuid,
  note text not null default '',
  created_at timestamptz not null default now(),
  created_by uuid default auth.uid(),
  updated_at timestamptz,
  updated_by uuid,
  unique (person_id, stage),
  foreign key (organization_id, person_id) references public.persons (organization_id, id) on delete cascade,
  -- a stage that was awarded can't be deleted from the configuration
  foreign key (organization_id, stage) references public.award_stages (organization_id, key) on update cascade on delete restrict,
  foreign key (organization_id, event_id) references public.events (organization_id, id) on delete set null (event_id)
);
create index person_awards_person on public.person_awards (person_id);
create index person_awards_event on public.person_awards (event_id);
create trigger touch before update on public.person_awards for each row execute function app.touch();

alter table public.award_tracks enable row level security;
alter table public.award_stages enable row level security;
alter table public.person_awards enable row level security;

create policy read on public.award_tracks for select to authenticated using (app.is_member(organization_id));
create policy write on public.award_tracks for all to authenticated
  using (app.can(organization_id, 'org.admin')) with check (app.can(organization_id, 'org.admin'));
create policy read on public.award_stages for select to authenticated using (app.is_member(organization_id));
create policy write on public.award_stages for all to authenticated
  using (app.can(organization_id, 'org.admin')) with check (app.can(organization_id, 'org.admin'));

create function app.can_award(org uuid, person uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select app.can(org, 'awards.write') or app.leads_person(person) $$;

create policy read on public.person_awards for select to authenticated
  using (app.can(organization_id, 'awards.read') or app.can_act_for(person_id) or app.leads_person(person_id));
create policy write on public.person_awards for all to authenticated
  using (app.can_award(organization_id, person_id)) with check (app.can_award(organization_id, person_id));

-- apply_config: awards come from the configuration like group kinds (tracks and stages missing from
-- it are deleted; that fails for stages somebody already has)
create or replace function app.apply_awards(org uuid, tracks jsonb) returns void language plpgsql set search_path = '' as $$
begin
  insert into public.award_tracks (organization_id, key, name, color, sort)
  select org, t ->> 'key', t ->> 'name', coalesce(t ->> 'color', 'grey'), ord::integer
  from jsonb_array_elements(tracks) with ordinality as x(t, ord)
  on conflict (organization_id, key) do update set name = excluded.name, color = excluded.color, sort = excluded.sort;

  insert into public.award_stages (organization_id, key, track, name, badge_color, sort)
  select org, s ->> 'key', t ->> 'key', s ->> 'name', coalesce(s ->> 'badge', 'grey'), (tord * 100 + sord)::integer
  from jsonb_array_elements(tracks) with ordinality as x(t, tord),
       jsonb_array_elements(coalesce(t -> 'stages', '[]')) with ordinality as y(s, sord)
  on conflict (organization_id, key) do update set track = excluded.track, name = excluded.name,
    badge_color = excluded.badge_color, sort = excluded.sort;

  delete from public.award_stages where organization_id = org and key not in (
    select s ->> 'key' from jsonb_array_elements(tracks) t, jsonb_array_elements(coalesce(t -> 'stages', '[]')) s);
  delete from public.award_tracks where organization_id = org and key not in (select t ->> 'key' from jsonb_array_elements(tracks) t);
end $$;

-- apply_config (0003) with awards: "awards": [{"key", "name", "color", "stages": [{"key", "name", "badge"}]}]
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
  insert into public.calendars (organization_id, key, name, description, google_calendar_id, sort)
  select org, c ->> 'key', c ->> 'name', coalesce(c ->> 'description', ''), c ->> 'google_calendar_id', ord::integer
  from jsonb_array_elements(coalesce(cfg -> 'calendars', '[]')) with ordinality as t(c, ord)
  on conflict (organization_id, key) do update set name = excluded.name, description = excluded.description,
    google_calendar_id = excluded.google_calendar_id, sort = excluded.sort;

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

revoke execute on function app.apply_awards(uuid, jsonb) from anon, authenticated, public;

-- ---------------------------------------------------------------------------------------------
-- 2. Attendance of events without registration
-- ---------------------------------------------------------------------------------------------
create table public.event_attendance (
  organization_id uuid not null,
  event_id uuid not null,
  person_id uuid not null,
  attended boolean not null default true,
  note text not null default '',
  created_at timestamptz not null default now(),
  created_by uuid default auth.uid(),
  updated_at timestamptz,
  updated_by uuid,
  primary key (event_id, person_id),
  foreign key (organization_id, event_id) references public.events (organization_id, id) on delete cascade,
  foreign key (organization_id, person_id) references public.persons (organization_id, id) on delete cascade
);
create index event_attendance_person on public.event_attendance (person_id);
create trigger touch before update on public.event_attendance for each row execute function app.touch();

alter table public.event_attendance enable row level security;
create policy read on public.event_attendance for select to authenticated
  using (app.manages_registrations(organization_id, event_id) or app.can(organization_id, 'registrations.read')
         or app.can_act_for(person_id));
create policy write on public.event_attendance for all to authenticated
  using (app.manages_registrations(organization_id, event_id))
  with check (app.manages_registrations(organization_id, event_id));

grant execute on function app.can_award(uuid, uuid) to authenticated, service_role;
