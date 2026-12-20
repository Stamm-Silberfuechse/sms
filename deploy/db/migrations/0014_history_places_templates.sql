-- 1. A person's history: joining and leaving groups and households, status and login changes. Kept
--    when a group or household is deleted (names are copied), so a child who moves out of the family
--    into an own household (public.make_independent) or gets an own login keeps everything.
-- 2. Attendance: organizers mark afterwards who actually took part in an event.
-- 3. Places: coordinates for event locations and household addresses (OpenStreetMap).
-- 4. Mail templates (MJML) per organization; a mail can pick one.

-- ---------------------------------------------------------------------------------------------
-- 1. History
-- ---------------------------------------------------------------------------------------------
create table public.person_history (
  id bigint generated always as identity primary key,
  organization_id uuid not null,
  person_id uuid not null,
  kind text not null check (kind in ('created', 'group_joined', 'group_left', 'group_function', 'household_joined',
                                     'household_left', 'household_role', 'status', 'login_linked', 'login_unlinked',
                                     'independent')),
  details jsonb not null default '{}'::jsonb,
  at timestamptz not null default now(),
  by uuid default auth.uid(),
  foreign key (organization_id, person_id) references public.persons (organization_id, id) on delete cascade
);
create index person_history_person on public.person_history (person_id, at desc);

alter table public.person_history enable row level security;
create policy read on public.person_history for select to authenticated
  using (app.can_read_person(organization_id, person_id));
-- written only by the triggers below

-- a deleted person takes its history along; rows deleted together with it log nothing
create function app.log_person(org uuid, person uuid, kind text, details jsonb) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if exists (select 1 from public.persons where id = person) then
    insert into public.person_history (organization_id, person_id, kind, details) values (org, person, kind, details);
  end if;
end $$;

create function app.log_group_membership() returns trigger language plpgsql security definer set search_path = '' as $$
declare
  r public.group_memberships := case when tg_op = 'DELETE' then old else new end;
  name text := coalesce((select g.name from public.groups g where g.id = r.group_id), 'gelöschte Gruppe');
begin
  if tg_op = 'INSERT' then
    perform app.log_person(r.organization_id, r.person_id, 'group_joined',
      jsonb_build_object('group_id', r.group_id, 'group', name, 'function', r.function));
  elsif tg_op = 'DELETE' then
    perform app.log_person(r.organization_id, r.person_id, 'group_left',
      jsonb_build_object('group_id', r.group_id, 'group', name, 'function', r.function, 'since', r.since));
  elsif new.function is distinct from old.function then
    perform app.log_person(r.organization_id, r.person_id, 'group_function',
      jsonb_build_object('group_id', r.group_id, 'group', name, 'from', old.function, 'to', new.function));
  end if;
  return null;
end $$;
create trigger log_history after insert or update or delete on public.group_memberships
  for each row execute function app.log_group_membership();

create function app.log_household_member() returns trigger language plpgsql security definer set search_path = '' as $$
declare
  r public.household_members := case when tg_op = 'DELETE' then old else new end;
  name text := coalesce((select h.name from public.households h where h.id = r.household_id), 'gelöschter Haushalt');
begin
  if tg_op = 'INSERT' then
    perform app.log_person(r.organization_id, r.person_id, 'household_joined',
      jsonb_build_object('household_id', r.household_id, 'household', name, 'role', r.role));
  elsif tg_op = 'DELETE' then
    perform app.log_person(r.organization_id, r.person_id, 'household_left',
      jsonb_build_object('household_id', r.household_id, 'household', name, 'role', r.role));
  elsif new.role is distinct from old.role then
    perform app.log_person(r.organization_id, r.person_id, 'household_role',
      jsonb_build_object('household_id', r.household_id, 'household', name, 'from', old.role, 'to', new.role));
  end if;
  return null;
end $$;
create trigger log_history after insert or update or delete on public.household_members
  for each row execute function app.log_household_member();

create function app.log_person_change() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    perform app.log_person(new.organization_id, new.id, 'created', jsonb_build_object('status', new.status));
    return null;
  end if;
  if new.status is distinct from old.status then
    perform app.log_person(new.organization_id, new.id, 'status', jsonb_build_object('from', old.status, 'to', new.status));
  end if;
  if new.account_id is distinct from old.account_id then
    if old.account_id is not null then
      perform app.log_person(new.organization_id, new.id, 'login_unlinked',
        jsonb_build_object('email', (select email from public.accounts where id = old.account_id)));
    end if;
    if new.account_id is not null then
      perform app.log_person(new.organization_id, new.id, 'login_linked',
        jsonb_build_object('email', (select email from public.accounts where id = new.account_id)));
    end if;
  end if;
  return null;
end $$;
create trigger log_history after insert or update on public.persons
  for each row execute function app.log_person_change();

-- what exists already: a start for everyone's history
insert into public.person_history (organization_id, person_id, kind, details, at, by)
select organization_id, id, 'created', jsonb_build_object('status', status), created_at, created_by from public.persons;
insert into public.person_history (organization_id, person_id, kind, details, at, by)
select m.organization_id, m.person_id, 'group_joined', jsonb_build_object('group_id', g.id, 'group', g.name, 'function', m.function),
       coalesce(m.since::timestamptz, p.created_at), null
from public.group_memberships m join public.groups g on g.id = m.group_id join public.persons p on p.id = m.person_id;
insert into public.person_history (organization_id, person_id, kind, details, at, by)
select m.organization_id, m.person_id, 'household_joined', jsonb_build_object('household_id', h.id, 'household', h.name, 'role', m.role),
       p.created_at, null
from public.household_members m join public.households h on h.id = m.household_id join public.persons p on p.id = m.person_id;

-- A child moves out of the family: an own household (as adult, by default with the family's
-- address), the former guardians become emergency contacts, the child memberships end. The person
-- stays the same record, so groups, registrations, photos, login and history stay with them.
create function public.make_independent(person uuid, keep_address boolean default true, guardians_as_contacts boolean default true)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  p public.persons;
  source public.households;
  household uuid;
  left_households text[];
begin
  select * into p from public.persons where id = person;
  if p.id is null then
    raise exception 'Diese Person gibt es nicht' using errcode = 'P0002';
  end if;
  if not app.can(p.organization_id, 'persons.write') then
    raise exception 'Das darf nur die Mitgliederverwaltung' using errcode = '42501';
  end if;
  select h.* into source from public.households h join public.household_members m on m.household_id = h.id
  where m.person_id = person and m.role = 'child' order by h.name limit 1;
  if source.id is null then
    raise exception '% ist in keinem Haushalt als Kind eingetragen', p.first_name using errcode = '22023';
  end if;

  insert into public.households (organization_id, name, street, zip, city, country, lat, lon, phone, email)
  values (p.organization_id, trim(p.first_name || ' ' || p.last_name),
          case when keep_address then source.street else '' end, case when keep_address then source.zip else '' end,
          case when keep_address then source.city else '' end, source.country,
          case when keep_address then source.lat end, case when keep_address then source.lon end,
          coalesce(nullif(p.mobile, ''), nullif(p.phone, ''), ''), coalesce(p.email, ''))
  returning id into household;
  insert into public.household_members (organization_id, household_id, person_id, role)
  values (p.organization_id, household, person, 'adult');

  if guardians_as_contacts then
    insert into public.emergency_contacts (organization_id, person_id, name, relation, phone, email, sort)
    select distinct on (g.id) p.organization_id, person, g.first_name || ' ' || g.last_name, 'Elternteil',
           coalesce(nullif(g.mobile, ''), nullif(g.phone, ''), ''), coalesce(g.email, ''), 100
    from public.household_members c
    join public.household_members gm on gm.household_id = c.household_id and gm.role = 'guardian'
    join public.persons g on g.id = gm.person_id
    where c.person_id = person and c.role = 'child'
      and not exists (select 1 from public.emergency_contacts e
                      where e.person_id = person and lower(e.name) = lower(g.first_name || ' ' || g.last_name));
  end if;

  select array_agg(h.name order by h.name) into left_households
  from public.household_members m join public.households h on h.id = m.household_id
  where m.person_id = person and m.role = 'child';
  delete from public.household_members where person_id = person and role = 'child';
  perform app.log_person(p.organization_id, person, 'independent', jsonb_build_object('from', left_households));
  return household;
end $$;

revoke execute on function public.make_independent(uuid, boolean, boolean) from anon, public;
grant execute on function public.make_independent(uuid, boolean, boolean) to authenticated;

-- ---------------------------------------------------------------------------------------------
-- 2. Attendance; taking over a participant finds an existing member and links all their
--    registrations (also from other events) instead of creating a duplicate
-- ---------------------------------------------------------------------------------------------
alter table public.event_registrations add column attended boolean;  -- null: not recorded

create or replace function public.registration_to_member(registration uuid) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  r public.event_registrations;
  s public.registration_submissions;
  guardian uuid;
  household uuid;
  person uuid;
  health jsonb;
begin
  select * into r from public.event_registrations where id = registration;
  if r.id is null then
    raise exception 'Diese Anmeldung gibt es nicht' using errcode = 'P0002';
  end if;
  if not app.can(r.organization_id, 'persons.write') then
    raise exception 'Mitglieder anlegen darf nur die Mitgliederverwaltung' using errcode = '42501';
  end if;
  if r.person_id is not null then
    return r.person_id;
  end if;
  select * into s from public.registration_submissions where id = r.submission_id;

  -- the same child may be a member already (or was taken over from another event)
  if r.birthday is not null then
    select id into person from public.persons
    where organization_id = r.organization_id and birthday = r.birthday
      and lower(trim(first_name)) = lower(trim(r.first_name)) and lower(trim(last_name)) = lower(trim(r.last_name))
    order by created_at limit 1;
  end if;

  if person is null then
    -- a sibling from the same submission who was taken over already: same household
    select hm.household_id into household from public.event_registrations o
    join public.household_members hm on hm.person_id = o.person_id and hm.role = 'child'
    where o.submission_id = s.id and o.person_id is not null limit 1;

    if household is null then
      select id into guardian from public.persons
      where organization_id = r.organization_id and lower(email) = lower(s.contact_email) limit 1;
      if guardian is not null then
        select household_id into household from public.household_members
        where person_id = guardian and role in ('guardian', 'adult') limit 1;
      else
        insert into public.persons (organization_id, status, first_name, last_name, email, phone)
        values (r.organization_id, 'none',
                coalesce(nullif(regexp_replace(trim(s.contact_name), '\s+\S+$', ''), ''), trim(s.contact_name)),
                coalesce(substring(trim(s.contact_name) from '\s(\S+)$'), ''),
                s.contact_email, nullif(s.contact_phone, ''))
        returning id into guardian;
      end if;
      if household is null then
        insert into public.households (organization_id, name, email, phone)
        values (r.organization_id, 'Familie ' || r.last_name, s.contact_email, s.contact_phone)
        returning id into household;
        insert into public.household_members (organization_id, household_id, person_id, role)
        values (r.organization_id, household, guardian, 'guardian');
      end if;
    end if;

    insert into public.persons (organization_id, status, first_name, last_name, birthday)
    values (r.organization_id, 'applicant', r.first_name, r.last_name, r.birthday)
    returning id into person;
    insert into public.household_members (organization_id, household_id, person_id, role)
    values (r.organization_id, household, person, 'child');
    health := jsonb_strip_nulls(jsonb_build_object('diet', nullif(r.diet, ''), 'allergies', nullif(r.allergies, '')));
    if health <> '{}'::jsonb then
      insert into public.person_details (organization_id, person_id, section, data)
      values (r.organization_id, person, 'health', health);
    end if;
  end if;

  update public.event_registrations set person_id = person
  where id = r.id
     or (organization_id = r.organization_id and person_id is null and r.birthday is not null and birthday = r.birthday
         and lower(trim(first_name)) = lower(trim(r.first_name)) and lower(trim(last_name)) = lower(trim(r.last_name)));
  return person;
end $$;

-- ---------------------------------------------------------------------------------------------
-- 3. Places (WGS84). Changing the address text without new coordinates drops the old ones.
-- ---------------------------------------------------------------------------------------------
alter table public.events
  add column location_lat double precision check (location_lat between -90 and 90),
  add column location_lon double precision check (location_lon between -180 and 180),
  add constraint events_location_point check ((location_lat is null) = (location_lon is null));
alter table public.households
  add column lat double precision check (lat between -90 and 90),
  add column lon double precision check (lon between -180 and 180),
  add constraint households_point check ((lat is null) = (lon is null));

create function app.drop_stale_point() returns trigger language plpgsql as $$
begin
  if tg_table_name = 'events' then
    if new.location is distinct from old.location
       and new.location_lat is not distinct from old.location_lat and new.location_lon is not distinct from old.location_lon then
      new.location_lat := null;
      new.location_lon := null;
    end if;
  elsif (new.street, new.zip, new.city, new.country) is distinct from (old.street, old.zip, old.city, old.country)
        and new.lat is not distinct from old.lat and new.lon is not distinct from old.lon then
    new.lat := null;
    new.lon := null;
  end if;
  return new;
end $$;
create trigger drop_stale_point before update on public.events for each row execute function app.drop_stale_point();
create trigger drop_stale_point before update on public.households for each row execute function app.drop_stale_point();

-- ---------------------------------------------------------------------------------------------
-- 4. Mail templates (MJML). Placeholders like {{inhalt}} are filled in by sms-api when rendering.
--    Without an own default template the built-in one of sms-api is used.
-- ---------------------------------------------------------------------------------------------
create table public.mail_templates (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations on delete cascade,
  name text not null check (trim(name) <> ''),
  description text not null default '',
  mjml text not null,
  is_default boolean not null default false,
  created_at timestamptz not null default now(),
  created_by uuid default auth.uid(),
  updated_at timestamptz,
  updated_by uuid,
  unique (organization_id, id)
);
create unique index mail_templates_one_default on public.mail_templates (organization_id) where is_default;
create trigger touch before update on public.mail_templates for each row execute function app.touch();

-- one default per organization: making one the default unsets the previous one
create function app.single_default_template() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.is_default then
    update public.mail_templates set is_default = false
    where organization_id = new.organization_id and is_default and id <> new.id;
  end if;
  return new;
end $$;
create trigger single_default before insert or update of is_default on public.mail_templates
  for each row execute function app.single_default_template();

alter table public.mails add column template_id uuid,
  add foreign key (organization_id, template_id) references public.mail_templates (organization_id, id) on delete set null (template_id);

alter table public.mail_templates enable row level security;
create policy read on public.mail_templates for select to authenticated
  using (app.can(organization_id, 'mails.write') or app.can(organization_id, 'mails.approve') or app.can(organization_id, 'org.admin'));
create policy write on public.mail_templates for all to authenticated
  using (app.can(organization_id, 'mails.approve') or app.can(organization_id, 'org.admin'))
  with check (app.can(organization_id, 'mails.approve') or app.can(organization_id, 'org.admin'));

-- only the helpers the policies call; internal functions stay closed
revoke execute on function app.log_person(uuid, uuid, text, jsonb) from anon, authenticated, public;
