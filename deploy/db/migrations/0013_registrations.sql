-- Registrations for events. A calendar allows them (registration_enabled), an event switches them
-- on; then the event has a public link (/anmeldung/<slug>) that works without a login, so new
-- families can register too. One submission (a contact: e.g. a parent) holds any number of
-- participants (e.g. siblings). Deadline, costs per participant, a limit (more participants go on
-- the waiting list) and own form fields per event.
--
-- Submissions only come in through sms-api (service role), which checks deadline, limit, required
-- fields and - for a signed-in parent - that they may act for the members they register.
-- public.registration_to_member() turns a participant who is no member yet into an applicant.

alter table public.calendars add column registration_enabled boolean not null default false;

alter table public.events
  add column registration boolean not null default false,
  add column registration_deadline timestamptz,
  add column registration_fee numeric(10, 2) check (registration_fee is null or registration_fee >= 0),
  add column registration_limit integer check (registration_limit is null or registration_limit > 0),
  add column registration_info text not null default '',
  -- own fields: [{"key", "label", "type": text|textarea|number|boolean|select|date, "options": [], "required"}]
  add column registration_fields jsonb not null default '[]'::jsonb check (jsonb_typeof(registration_fields) = 'array'),
  add column registration_slug text unique;

create function app.prepare_event_registration() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.registration and (tg_op = 'INSERT' or not old.registration or new.calendar_id is distinct from old.calendar_id) then
    if not exists (select 1 from public.calendars where id = new.calendar_id and registration_enabled) then
      raise exception 'Anmeldungen sind für diesen Kalender nicht eingeschaltet' using errcode = '23514';
    end if;
  end if;
  if new.registration and new.registration_slug is null then
    new.registration_slug := translate(encode(extensions.gen_random_bytes(9), 'base64'), '+/', '-_');
  end if;
  return new;
end $$;
create trigger prepare_registration before insert or update on public.events
  for each row execute function app.prepare_event_registration();

create type public.registration_status as enum ('registered', 'waitlist', 'cancelled');

create table public.registration_submissions (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  event_id uuid not null,
  contact_name text not null,
  contact_email text not null,
  contact_phone text not null default '',
  comment text not null default '',
  account_id uuid references public.accounts on delete set null,  -- when signed in
  created_at timestamptz not null default now(),
  unique (organization_id, id),
  foreign key (organization_id, event_id) references public.events (organization_id, id) on delete cascade
);
create index registration_submissions_event on public.registration_submissions (event_id);

create table public.event_registrations (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  event_id uuid not null,
  submission_id uuid not null,
  person_id uuid,                       -- the member, when known
  first_name text not null,
  last_name text not null,
  birthday date,
  diet text not null default '',
  allergies text not null default '',
  answers jsonb not null default '{}'::jsonb,  -- own fields of the event
  status public.registration_status not null default 'registered',
  paid boolean not null default false,
  note text not null default '',        -- internal, for the organizers
  created_at timestamptz not null default now(),
  updated_at timestamptz,
  updated_by uuid,
  foreign key (organization_id, event_id) references public.events (organization_id, id) on delete cascade,
  foreign key (organization_id, submission_id) references public.registration_submissions (organization_id, id) on delete cascade,
  foreign key (organization_id, person_id) references public.persons (organization_id, id) on delete set null (person_id)
);
create index event_registrations_event on public.event_registrations (event_id);
create index event_registrations_person on public.event_registrations (person_id);
create trigger touch before update on public.event_registrations for each row execute function app.touch();

-- who organizes an event's registrations: calendar editors and the leaders of the event's groups
create function app.manages_registrations(org uuid, event uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select app.can(org, 'events.write')
      or exists (select 1 from public.event_groups
                 where event_id = event and group_id in (select app.led_group_ids())) $$;

create function app.own_submission(submission uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.registration_submissions where id = submission and account_id = auth.uid()) $$;

-- still open: switched on, deadline not passed, event not started
create function app.registration_open(event uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.events
                 where id = event and registration
                   and coalesce(registration_deadline, starts_at) > now() and starts_at > now()) $$;

alter table public.registration_submissions enable row level security;
alter table public.event_registrations enable row level security;

create policy read on public.registration_submissions for select to authenticated
  using (app.manages_registrations(organization_id, event_id) or account_id = auth.uid());
create policy remove on public.registration_submissions for delete to authenticated
  using (app.manages_registrations(organization_id, event_id));

create policy read on public.event_registrations for select to authenticated
  using (app.manages_registrations(organization_id, event_id) or app.own_submission(submission_id)
         or (person_id is not null and app.can_act_for(person_id)));
create policy edit on public.event_registrations for update to authenticated
  using (app.manages_registrations(organization_id, event_id))
  with check (app.manages_registrations(organization_id, event_id));
create policy remove on public.event_registrations for delete to authenticated
  using (app.manages_registrations(organization_id, event_id)
         or ((app.own_submission(submission_id) or (person_id is not null and app.can_act_for(person_id)))
             and app.registration_open(event_id)));

-- A participant who is no member yet becomes an applicant ('applicant'), in a household with the
-- contact as guardian. Participants of the same submission (siblings) share that household; a
-- contact whose email is already known is reused instead of created twice.
create function public.registration_to_member(registration uuid) returns uuid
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
  update public.event_registrations set person_id = person where id = r.id;
  return person;
end $$;

revoke execute on function public.registration_to_member(uuid) from anon, public;
grant execute on function public.registration_to_member(uuid) to authenticated, service_role;
grant execute on function app.manages_registrations(uuid, uuid), app.own_submission(uuid), app.registration_open(uuid)
  to authenticated, service_role;

alter publication supabase_realtime add table public.event_registrations;
