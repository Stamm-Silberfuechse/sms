-- Verschlüsselung an den Datensatz gebunden (#12).
--   1. Werte im Format "enc:v2:…" (deploy/api/src/vault.js): app.is_sealed nimmt v1 und v2.
--   2. In die versiegelten Spalten schreibt nur sms-api: Für Logins (Rolle authenticated) lehnt ein Trigger jede Änderung von
--      person_details.data und event_registrations.diet/allergies/answers ab, außer sms-api hat den Merker sms.via_api gesetzt
--      (db.js, asUser). Über PostgREST lässt sich der Merker nicht setzen. So kann niemand ein Chiffrat in eine andere Zeile kopieren.
--   3. registration_to_member() kopiert Ernährung/Allergien nicht mehr (sie sind an die Anmeldung gebunden); das macht sms-api.
--   4. person_export() liefert die id der Anmeldungen mit (ihre verschlüsselten Teile sind daran gebunden).

create or replace function app.is_sealed(v text) returns boolean language sql immutable set search_path = '' as $$
  select v is null or v = '' or v ~ '^enc:v[12]:[0-9a-f]{8}:[A-Za-z0-9+/=]+$' $$;

create function app.guard_sealed_columns() returns trigger language plpgsql set search_path = '' as $$
declare
  changed boolean;
begin
  if current_user <> 'authenticated' or coalesce(current_setting('sms.via_api', true), '') = 'on' then
    return new;
  end if;
  if tg_table_name = 'person_details' then
    changed := tg_op = 'INSERT' and new.data <> '{}'::jsonb or tg_op = 'UPDATE' and new.data is distinct from old.data;
  else
    changed := tg_op = 'INSERT' and (new.diet <> '' or new.allergies <> '' or new.answers <> '{}'::jsonb)
      or tg_op = 'UPDATE' and (new.diet is distinct from old.diet or new.allergies is distinct from old.allergies
                               or new.answers is distinct from old.answers);
  end if;
  if changed then
    raise exception 'Verschlüsselte Angaben werden nur über den Server gespeichert.' using errcode = '42501';
  end if;
  return new;
end $$;
create trigger guard_sealed_columns before insert or update on public.person_details
  for each row execute function app.guard_sealed_columns();
create trigger guard_sealed_columns before insert or update on public.event_registrations
  for each row execute function app.guard_sealed_columns();

create or replace function public.registration_to_member(registration uuid) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  r public.event_registrations;
  s public.registration_submissions;
  guardian uuid;
  household uuid;
  person uuid;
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
    -- diet and allergies are bound to the registration's row (#12): sms-api moves them into the member's health data
    -- (POST /api/sensitive/registrations/:id/to-member), this function no longer copies the ciphertext
  end if;

  update public.event_registrations set person_id = person
  where id = r.id
     or (organization_id = r.organization_id and person_id is null and r.birthday is not null and birthday = r.birthday
         and lower(trim(first_name)) = lower(trim(r.first_name)) and lower(trim(last_name)) = lower(trim(r.last_name)));
  return person;
end $$;

create or replace function public.person_export(person uuid) returns jsonb language plpgsql stable set search_path = '' as $$
declare
  p jsonb;
begin
  select to_jsonb(x) - 'search' into p from public.persons x where x.id = person;
  if p is null then
    return null;
  end if;
  return jsonb_build_object(
    'person', p,
    'details', coalesce((select jsonb_agg(jsonb_build_object('section', d.section, 'data', d.data, 'updated_at', d.updated_at))
                         from public.person_details d where d.person_id = person), '[]'),
    'emergency_contacts', coalesce((select jsonb_agg(to_jsonb(c) - 'organization_id' order by c.sort)
                                    from public.emergency_contacts c where c.person_id = person), '[]'),
    'households', coalesce((select jsonb_agg(jsonb_build_object('role', m.role, 'household', to_jsonb(h) - 'organization_id'))
                            from public.household_members m join public.households h on h.id = m.household_id
                            where m.person_id = person), '[]'),
    'groups', coalesce((select jsonb_agg(jsonb_build_object('group', g.name, 'function', m.function, 'since', m.since))
                        from public.group_memberships m join public.groups g on g.id = m.group_id where m.person_id = person), '[]'),
    'history', coalesce((select jsonb_agg(jsonb_build_object('at', h.at, 'kind', h.kind, 'details', h.details) order by h.at)
                         from public.person_history h where h.person_id = person), '[]'),
    'awards', coalesce((select jsonb_agg(jsonb_build_object('stage', a.stage, 'awarded_on', a.awarded_on, 'note', a.note))
                        from public.person_awards a where a.person_id = person), '[]'),
    'registrations', coalesce((select jsonb_agg(jsonb_build_object('id', r.id, 'event', e.title, 'starts_at', e.starts_at, 'status', r.status,
                                 'paid', r.paid, 'attended', r.attended, 'diet', r.diet, 'allergies', r.allergies,
                                 'answers', r.answers, 'note', r.note, 'created_at', r.created_at) order by e.starts_at)
                               from public.event_registrations r join public.events e on e.id = r.event_id
                               where r.person_id = person), '[]'),
    'attendance', coalesce((select jsonb_agg(jsonb_build_object('event', e.title, 'starts_at', e.starts_at, 'attended', a.attended,
                              'note', a.note) order by e.starts_at)
                            from public.event_attendance a join public.events e on e.id = a.event_id
                            where a.person_id = person), '[]'),
    'photos', (select count(*) from public.photo_faces f where f.person_id = person),
    'fees', coalesce((select jsonb_agg(jsonb_build_object('year', f.year, 'months', f.months, 'amount', f.amount,
                         'collected_at', f.collected_at) order by f.year)
                      from public.fee_entries f where f.person_id = person), '[]')
  ) || app.person_export_extras(person);
end $$;
