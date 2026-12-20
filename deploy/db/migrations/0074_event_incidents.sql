-- Vorfälle (issue #285): what the leaders note during an event (injury, medicine given, ...), also offline in the Fahrtenmappe
-- and sent once there is a connection. Only added, never changed. The text is sealed by sms-api like health data (DATA_KEY);
-- readable by the direct leaders of the event's groups (app.leads_event_directly, #284), written only by sms-api. The id comes
-- from the device, so a second send of the same entry changes nothing.

create table public.event_incidents (
  id uuid primary key,
  organization_id uuid not null,
  event_id uuid not null,
  person_id uuid,
  registration_id uuid references public.event_registrations on delete set null,
  person_name text not null default '' check (length(person_name) <= 200),
  occurred_at timestamptz not null,
  note text not null check (note <> '' and app.is_sealed(note)),
  created_at timestamptz not null default now(),
  created_by uuid default auth.uid(),
  foreign key (organization_id, event_id) references public.events (organization_id, id) on delete cascade,
  foreign key (organization_id, person_id) references public.persons (organization_id, id) on delete set null (person_id)
);
create index event_incidents_event on public.event_incidents (event_id, occurred_at);
alter table public.event_incidents enable row level security;
create policy read on public.event_incidents for select to authenticated using (app.leads_event_directly(event_id));
-- written only by sms-api (it seals the text), after checking that the user leads the event (grants.sql: no writing for logins)
create trigger zz_activity after insert or update or delete on public.event_incidents
  for each row execute function app.log_activity();

-- the Fahrtenmappe brings the incidents noted so far (sealed; sms-api opens them)
create or replace function app.offline_bundle(event uuid, device text) returns jsonb language plpgsql security definer set search_path = '' as $$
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
    'participants', participants,
    'incidents', coalesce((select jsonb_agg(jsonb_build_object('id', i.id, 'person_id', i.person_id, 'registration_id', i.registration_id,
      'person_name', i.person_name, 'occurred_at', i.occurred_at, 'note', i.note) order by i.occurred_at)
      from public.event_incidents i where i.event_id = e.id), '[]'::jsonb));
end $$;

-- the read policy above runs as the login
grant execute on function app.leads_event_directly(uuid) to authenticated;
