-- Löschfristen für alle Datenarten (#10, Art. 5 Abs. 1 e, Art. 17, Art. 25 Abs. 2 DSGVO; § 147 AO).
--   1. "Ehemalig" nur mit Austrittsdatum ("Mitglied bis"): sonst würde die Person nie fällig.
--   2. Beitragseinträge bleiben für die steuerliche Frist erhalten, wenn die Person gelöscht wird (ohne Personenbezug).
--   3. Neue Fristen, Einstellungen in organizations.settings -> 'privacy' (Monate, Finanzdaten in Jahren):
--        person_months     ehemalige Mitglieder ganz löschen, nach dem Austritt (Standard 36: Verjährung)
--        contact_months    Kontaktdaten der Anmeldenden und Namen von Gästen, nach dem Termin (Standard 12)
--        signature_months  Unterschriften unter Anmeldungen, nach dem Termin (Standard 36)
--        finance_years     Beitragseinträge und SEPA-Dateien, nach Ende des Jahres (Standard 10)
--        file_tags.retention_months  Dokumente ehemaliger Mitglieder je Tag, nach dem Austritt (leer = bis die Person gelöscht wird)
--   4. Automatisches Löschen ist ohne Einstellung an (sms-api liest settings.privacy.auto, fehlend = an).

-- 1. former members always have an end date
select set_config('app.skip_activity', 'on', true);
update public.persons set member_until = current_date where status = 'former' and member_until is null;
select set_config('app.skip_activity', '', true);

create function app.former_needs_date() returns trigger language plpgsql set search_path = '' as $$
begin
  if new.status = 'former' and new.member_until is null then
    raise exception 'Für „Ehemalig“ fehlt das Austrittsdatum („Mitglied bis“).' using errcode = '23514';
  end if;
  return new;
end $$;
revoke execute on function app.former_needs_date() from anon, authenticated, public;
create trigger former_needs_date before insert or update of status, member_until on public.persons
  for each row execute function app.former_needs_date();

-- 2. fee entries outlive the person (without the reference to it) until the financial retention ends
alter table public.fee_entries alter column person_id drop not null;
alter table public.fee_entries drop constraint fee_entries_organization_id_person_id_fkey;
alter table public.fee_entries add constraint fee_entries_organization_id_person_id_fkey
  foreign key (organization_id, person_id) references public.persons (organization_id, id) on delete set null (person_id);

-- 3. documents: a retention period per tag
alter table public.file_tags add column retention_months integer check (retention_months between 0 and 240);

create or replace function app.retention_candidates(org uuid)
returns table (kind text, id uuid, label text, since date)
language sql stable security definer set search_path = '' as $$
  select 'former_health', p.id, p.first_name || ' ' || p.last_name, p.member_until
  from public.persons p
  where p.organization_id = org and p.status = 'former' and p.member_until is not null
    and p.member_until < current_date - make_interval(months => app.privacy_months(org, 'health_months', 3))
    and (exists (select 1 from public.person_details d where d.person_id = p.id and d.section = 'health')
         or exists (select 1 from public.emergency_contacts c where c.person_id = p.id))
  union all
  select 'former_bank', p.id, p.first_name || ' ' || p.last_name, p.member_until
  from public.persons p
  where p.organization_id = org and p.status = 'former' and p.member_until is not null
    and p.member_until < current_date - make_interval(months => app.privacy_months(org, 'bank_months', 14))
    and exists (select 1 from public.person_details d where d.person_id = p.id and d.section = 'bank')
    and not exists (select 1 from public.fee_entries e where e.person_id = p.id
                    and e.collected_at > now() - make_interval(months => app.privacy_months(org, 'bank_months', 14)))
  union all
  select 'registration_health', r.id, r.first_name || ' ' || r.last_name || ' · ' || e.title, coalesce(e.ends_at, e.starts_at)::date
  from public.event_registrations r join public.events e on e.id = r.event_id
  where r.organization_id = org
    and coalesce(e.ends_at, e.starts_at) < now() - make_interval(months => app.privacy_months(org, 'registration_months', 3))
    and (r.diet <> '' or r.allergies <> '' or r.answers <> '{}'::jsonb)
  union all
  select 'former_clearance', p.id, p.first_name || ' ' || p.last_name, p.member_until
  from public.persons p
  where p.organization_id = org and p.status = 'former' and p.member_until is not null
    and p.member_until < current_date - make_interval(months => app.privacy_months(org, 'clearance_months', 6))
    and exists (select 1 from public.person_clearances c where c.person_id = p.id)
  union all
  select 'former_document', f.id, p.first_name || ' ' || p.last_name || ' · ' || t.name || ' · ' || f.name, p.member_until
  from public.person_files f
  join public.file_tags t on t.id = f.tag_id
  join public.persons p on p.id = f.person_id
  where f.organization_id = org and t.retention_months is not null and p.status = 'former'
    and p.member_until < current_date - make_interval(months => t.retention_months)
  union all
  select 'registration_contact', s.id, s.contact_name || ' · ' || e.title, coalesce(e.ends_at, e.starts_at)::date
  from public.registration_submissions s join public.events e on e.id = s.event_id
  where s.organization_id = org
    and coalesce(e.ends_at, e.starts_at) < now() - make_interval(months => app.privacy_months(org, 'contact_months', 12))
    and (s.contact_name <> '' or s.contact_email <> '' or s.contact_phone <> '' or s.comment <> '')
  union all
  select 'registration_guest', r.id, r.first_name || ' ' || r.last_name || ' · ' || e.title, coalesce(e.ends_at, e.starts_at)::date
  from public.event_registrations r join public.events e on e.id = r.event_id
  where r.organization_id = org and r.person_id is null
    and coalesce(e.ends_at, e.starts_at) < now() - make_interval(months => app.privacy_months(org, 'contact_months', 12))
    and not (r.first_name = '(gelöscht)' and r.last_name = '' and r.birthday is null and r.note = '')
  union all
  select 'registration_signature', g.submission_id, g.signed_name || ' · ' || e.title, coalesce(e.ends_at, e.starts_at)::date
  from public.registration_signatures g
  join public.registration_submissions s on s.id = g.submission_id
  join public.events e on e.id = s.event_id
  where g.organization_id = org
    and coalesce(e.ends_at, e.starts_at) < now() - make_interval(months => app.privacy_months(org, 'signature_months', 36))
  union all
  select 'old_fees', f.id, coalesce((select p.first_name || ' ' || p.last_name from public.persons p where p.id = f.person_id), 'ohne Person')
                           || ' · ' || f.year, make_date(f.year, 12, 31)
  from public.fee_entries f
  where f.organization_id = org and f.year < extract(year from current_date)::integer - app.privacy_months(org, 'finance_years', 10)
  union all
  select 'old_sepa', r.id, r.reference, r.collection_date
  from public.sepa_runs r
  where r.organization_id = org
    and extract(year from r.collection_date)::integer < extract(year from current_date)::integer - app.privacy_months(org, 'finance_years', 10)
  union all
  select 'former_person', p.id, p.first_name || ' ' || p.last_name, p.member_until
  from public.persons p
  where p.organization_id = org and p.status = 'former' and p.member_until is not null
    and p.member_until < current_date - make_interval(months => app.privacy_months(org, 'person_months', 36)) $$;
revoke execute on function app.retention_candidates(uuid) from anon, authenticated, public;

create or replace function public.retention_overview(org uuid) returns table (kind text, count integer, items jsonb)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not app.can(org, 'org.admin') then
    raise exception 'Dafür fehlt dir die Berechtigung.' using errcode = '42501';
  end if;
  return query
    select k.kind, count(c.id)::integer,
           coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'label', c.label, 'since', c.since) order by c.since, c.label)
                    filter (where c.id is not null), '[]')
    from (values ('former_health'), ('former_bank'), ('registration_health'), ('former_clearance'), ('former_document'),
                 ('registration_contact'), ('registration_guest'), ('registration_signature'), ('old_fees'), ('old_sepa'),
                 ('former_person')) k(kind)
    left join app.retention_candidates(org) c on c.kind = k.kind
    group by k.kind;
end $$;

-- deletes what is due (kinds: null = all); the storage objects of deleted files and avatars go with sms-api's cleanup
create or replace function public.apply_retention(org uuid, kinds text[] default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  result jsonb := '{}'::jsonb;
  k text;
  skip text := current_setting('app.skip_activity', true);
begin
  if not (coalesce(auth.role(), '') in ('', 'service_role') or app.can(org, 'org.admin')) then
    raise exception 'Dafür fehlt dir die Berechtigung.' using errcode = '42501';
  end if;
  create temp table if not exists pg_temp.due on commit drop as select * from app.retention_candidates(org) limit 0;
  truncate pg_temp.due;
  insert into pg_temp.due select * from app.retention_candidates(org) c where kinds is null or c.kind = any (kinds);
  perform set_config('app.skip_activity', 'on', true);

  delete from public.person_details d using pg_temp.due x where x.kind = 'former_health' and d.person_id = x.id and d.section = 'health';
  delete from public.emergency_contacts c using pg_temp.due x where x.kind = 'former_health' and c.person_id = x.id;
  delete from public.person_details d using pg_temp.due x where x.kind = 'former_bank' and d.person_id = x.id and d.section = 'bank';
  update public.event_registrations r set diet = '', allergies = '', answers = '{}'::jsonb
    from pg_temp.due x where x.kind = 'registration_health' and r.id = x.id;
  delete from public.person_clearances c using pg_temp.due x where x.kind = 'former_clearance' and c.person_id = x.id;
  delete from public.person_files f using pg_temp.due x where x.kind = 'former_document' and f.id = x.id;
  update public.registration_submissions s set contact_name = '', contact_email = '', contact_phone = '', comment = ''
    from pg_temp.due x where x.kind = 'registration_contact' and s.id = x.id;
  update public.event_registrations r set first_name = '(gelöscht)', last_name = '', birthday = null, note = ''
    from pg_temp.due x where x.kind = 'registration_guest' and r.id = x.id;
  delete from public.registration_signatures g using pg_temp.due x where x.kind = 'registration_signature' and g.submission_id = x.id;
  delete from public.fee_entries f using pg_temp.due x where x.kind = 'old_fees' and f.id = x.id;
  delete from public.sepa_runs r using pg_temp.due x where x.kind = 'old_sepa' and r.id = x.id;
  -- last: the person itself (what hangs on it goes with it; fee entries stay without it)
  delete from public.persons p using pg_temp.due x where x.kind = 'former_person' and p.id = x.id;

  foreach k in array array['former_health', 'former_bank', 'registration_health', 'former_clearance', 'former_document',
                          'registration_contact', 'registration_guest', 'registration_signature', 'old_fees', 'old_sepa', 'former_person'] loop
    result := result || jsonb_build_object(k, (select count(*) from pg_temp.due where kind = k));
  end loop;

  perform set_config('app.skip_activity', coalesce(skip, ''), true);
  if (select sum(v::integer) from jsonb_each_text(result) e(k, v)) > 0 then
    perform app.log_event(org, auth.uid(), 'privacy.retention', 'privacy', 'Fällige Daten gelöscht', result);
  end if;
  return result;
end $$;
revoke execute on function public.apply_retention(uuid, text[]) from anon, public;
grant execute on function public.apply_retention(uuid, text[]) to authenticated, service_role;
