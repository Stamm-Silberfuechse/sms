-- Fahrtenmappe (issue #284): what the leaders of an event's groups take offline. sms-api builds it with app.offline_bundle()
-- (as the user, decrypts the health parts with DATA_KEY and logs the download); the app encrypts it on the device with a key
-- that only the passkey gives (WebAuthn PRF), so the server never knows that key.
--
--   who        only the direct leaders of the event's groups (not of groups above them, no role), not while "Rollentausch"
--   when       from the day before the event starts to the day after it ends (Europe/Berlin); outside that, no download
--   whom       events with registration: the registered; otherwise the members of the event's groups (with subgroups) and
--              the guests ticked in the attendance
--   what       names, nickname, birthday, photo, the person's own phone, guardians (names and phones), emergency contacts,
--              the health section (sealed), diet/allergies/answers of the registration (sealed), photo consents, attendance
--   offline_bundles   every download, so a device deletes a bundle that is revoked or no longer allowed when it is online

/** the person (of this login) leads one of the event's groups itself */
create function app.leads_event_directly(event uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select app.view_as_key() is null and exists (
    select 1 from public.event_groups eg
    join public.group_memberships m on m.group_id = eg.group_id and m.function = 'leader'
    join public.persons p on p.id = m.person_id and p.status <> 'former'
    where eg.event_id = event and p.id in (select app.my_person_ids())) $$;

/** from the start of the day before the event to the end of the day after it (Europe/Berlin) */
create function app.offline_window(e public.events, out valid_from timestamptz, out valid_until timestamptz)
language sql immutable set search_path = '' as $$
  select ((e.starts_at at time zone 'Europe/Berlin')::date - 1)::timestamp at time zone 'Europe/Berlin',
         ((coalesce(e.ends_at, e.starts_at) at time zone 'Europe/Berlin')::date + 2)::timestamp at time zone 'Europe/Berlin' $$;

create table public.offline_bundles (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  event_id uuid not null,
  account_id uuid not null references public.accounts on delete cascade,
  device text not null default '' check (length(device) <= 120),
  persons integer not null default 0,
  created_at timestamptz not null default now(),
  valid_until timestamptz not null,
  revoked_at timestamptz,
  foreign key (organization_id, event_id) references public.events (organization_id, id) on delete cascade
);
create index offline_bundles_account on public.offline_bundles (account_id);
alter table public.offline_bundles enable row level security;
-- each login sees and revokes its own downloads (Mein Konto); written by app.offline_bundle()
create policy own_read on public.offline_bundles for select to authenticated using (account_id = auth.uid());
create policy own_revoke on public.offline_bundles for update to authenticated using (account_id = auth.uid()) with check (account_id = auth.uid());

/** may this login take the event offline, and from when to when */
create function public.offline_allowed(event uuid) returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('allowed', app.leads_event_directly(e.id), 'valid_from', w.valid_from, 'valid_until', w.valid_until,
    'open', now() >= w.valid_from and now() < w.valid_until)
  from public.events e, app.offline_window(e) w where e.id = event $$;

/** of the given downloads of this login, those that still count (not revoked, not over, still leading the event) */
create function public.offline_bundles_valid(ids uuid[]) returns uuid[] language sql stable security definer set search_path = '' as $$
  select coalesce(array_agg(b.id), '{}') from public.offline_bundles b
  where b.id = any (ids) and b.account_id = auth.uid() and b.revoked_at is null and now() < b.valid_until
    and app.leads_event_directly(b.event_id) $$;

/** what a person is in the bundle: no address, no e-mail, no bank data */
create function app.offline_person(p public.persons) returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'person_id', p.id, 'first_name', p.first_name, 'last_name', p.last_name, 'nickname', coalesce(p.nickname, ''),
    'birthday', p.birthday, 'phone', coalesce(nullif(p.mobile, ''), nullif(p.phone, ''), ''), 'photo_path', p.photo_path,
    'photo_consent', jsonb_build_object('website', p.photo_consent, 'social', p.photo_consent_social, 'print', p.photo_consent_print),
    'health', coalesce((select d.data from public.person_details d where d.person_id = p.id and d.section = 'health'), '{}'::jsonb),
    'emergency_contacts', coalesce((select jsonb_agg(jsonb_build_object('name', c.name, 'relation', c.relation, 'phone', c.phone)
      order by c.sort, c.name) from public.emergency_contacts c where c.person_id = p.id), '[]'::jsonb),
    'guardians', coalesce((select jsonb_agg(distinct jsonb_build_object('name', g.first_name || ' ' || g.last_name,
      'phone', coalesce(nullif(g.mobile, ''), nullif(g.phone, ''), nullif(h.phone, ''), '')))
      from public.household_members child
      join public.households h on h.id = child.household_id
      join public.household_members gm on gm.household_id = child.household_id and gm.role = 'guardian' and gm.person_id <> p.id
      join public.persons g on g.id = gm.person_id
      where child.person_id = p.id and child.role = 'child'), '[]'::jsonb)) $$;

/** the Fahrtenmappe of an event, for its direct leaders while the window is open; notes the download */
create function app.offline_bundle(event uuid, device text) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  e public.events;
  w record;
  participants jsonb;
  bundle_id uuid;
begin
  select * into e from public.events where id = event;
  if e.id is null or not app.leads_event_directly(event) then
    raise exception 'Die Fahrtenmappe gibt es nur für die Leitung der Gruppen des Termins.' using errcode = '42501';
  end if;
  select * into w from app.offline_window(e);
  if now() < w.valid_from or now() >= w.valid_until then
    raise exception 'Die Fahrtenmappe gibt es nur vom Tag vor bis zum Tag nach dem Termin.' using errcode = 'P0001', hint = 'window';
  end if;

  if e.registration_slug is not null then
    -- with registration: the registered, members with their data, others (e.g. new families) with the registration's names
    select coalesce(jsonb_agg(x.v order by x.v ->> 'last_name', x.v ->> 'first_name'), '[]'::jsonb) into participants from (
      select coalesce(app.offline_person(p), jsonb_build_object('person_id', null, 'first_name', r.first_name, 'last_name', r.last_name,
          'nickname', '', 'birthday', r.birthday, 'phone', '', 'photo_path', null, 'photo_consent', null, 'health', '{}'::jsonb,
          'emergency_contacts', '[]'::jsonb, 'guardians', '[]'::jsonb))
        || jsonb_build_object('registration', jsonb_build_object('id', r.id, 'diet', r.diet, 'allergies', r.allergies, 'answers', r.answers),
             'attended', r.attended) as v
      from public.event_registrations r left join public.persons p on p.id = r.person_id
      where r.event_id = event and r.status = 'registered') x;
  else
    select coalesce(jsonb_agg(app.offline_person(p) || jsonb_build_object('registration', null, 'attended', a.attended,
        'guest', not exists (select 1 from public.group_memberships m join public.event_groups eg on eg.event_id = event
          where m.person_id = p.id and m.group_id in (select app.group_subtree(eg.group_id))))
      order by p.last_name, p.first_name), '[]'::jsonb) into participants
    from public.persons p left join public.event_attendance a on a.event_id = event and a.person_id = p.id
    where p.organization_id = e.organization_id and p.status <> 'former' and (
      p.id in (select m.person_id from public.event_groups eg join public.group_memberships m
               on m.group_id in (select app.group_subtree(eg.group_id)) where eg.event_id = event)
      or a.person_id is not null);
  end if;

  insert into public.offline_bundles (organization_id, event_id, account_id, device, persons, valid_until)
  values (e.organization_id, e.id, auth.uid(), left(coalesce(device, ''), 120), jsonb_array_length(participants), w.valid_until)
  returning id into bundle_id;

  return jsonb_build_object(
    'id', bundle_id, 'organization_id', e.organization_id, 'created_at', now(), 'valid_from', w.valid_from, 'valid_until', w.valid_until,
    'event', jsonb_build_object('id', e.id, 'title', e.title, 'description', e.description, 'location', e.location,
      'location_lat', e.location_lat, 'location_lon', e.location_lon, 'starts_at', e.starts_at, 'ends_at', e.ends_at,
      'all_day', e.all_day, 'end_time_unspecified', e.end_time_unspecified, 'registration', e.registration_slug is not null,
      'registration_fields', e.registration_fields,
      'groups', coalesce((select jsonb_agg(g.name order by g.sort, g.name) from public.event_groups eg
        join public.groups g on g.id = eg.group_id where eg.event_id = e.id), '[]'::jsonb)),
    'fields', coalesce((select jsonb_agg(jsonb_build_object('key', f.key, 'label', f.label, 'type', f.type, 'options', f.options)
      order by f.sort, f.label) from public.field_definitions f
      where f.organization_id = e.organization_id and f.section = 'health' and f.active), '[]'::jsonb),
    'participants', participants);
end $$;

revoke execute on function app.leads_event_directly(uuid), app.offline_window(public.events), app.offline_person(public.persons),
  app.offline_bundle(uuid, text) from anon, public;
-- app.* is not exposed by PostgREST: only sms-api (as the user) calls the bundle, so every download is logged
grant execute on function app.offline_bundle(uuid, text) to authenticated;
revoke execute on function public.offline_allowed(uuid), public.offline_bundles_valid(uuid[]) from anon, public;
grant execute on function public.offline_allowed(uuid), public.offline_bundles_valid(uuid[]) to authenticated;
