-- Data protection (DSGVO), see docs/privacy.md:
--   1. health and bank data, diet/allergies/answers of registrations and SEPA files are stored encrypted only
--      (sms-api encrypts with a key the database never sees; the database refuses clear text)
--   2. change history and activity log keep no sensitive values (only that something changed); existing ones removed
--   3. deleting a person removes the changed values from the activity log entries about them
--   4. storage limitation: retention settings, what is due, deleting it (by hand or daily by sms-api)
--   5. consent to health data in public registrations, the person's data as one document (Art. 15)

-- ---------------------------------------------------------------------------------------------
-- 1. encrypted values: "enc:v1:<key id>:<base64>" (see deploy/api/src/vault.js); empty is allowed
-- ---------------------------------------------------------------------------------------------
create function app.is_sealed(v text) returns boolean language sql immutable set search_path = '' as $$
  select v is null or v = '' or v ~ '^enc:v1:[0-9a-f]{8}:[A-Za-z0-9+/=]+$' $$;

-- every value of a jsonb object is an encrypted string
create function app.is_sealed_object(d jsonb) returns boolean language sql immutable set search_path = '' as $$
  select d is null or (jsonb_typeof(d) = 'object' and not exists (
    select 1 from jsonb_each(d) e where jsonb_typeof(e.value) <> 'string' or not app.is_sealed(e.value #>> '{}'))) $$;

-- not valid: existing rows are encrypted by `sms-admin.py seal`, which then validates the constraints
alter table public.person_details add constraint sealed check (app.is_sealed_object(data)) not valid;
alter table public.event_registrations add constraint sealed
  check (app.is_sealed(diet) and app.is_sealed(allergies) and app.is_sealed_object(answers)) not valid;
alter table public.sepa_runs add constraint sealed check (app.is_sealed(xml)) not valid;

-- ---------------------------------------------------------------------------------------------
-- 2. no sensitive values in the logs
-- ---------------------------------------------------------------------------------------------
-- {"old": .., "new": ..} -> {"sealed": true, "action": "set" | "changed" | "removed"}
create function app.mask_change(c jsonb) returns jsonb language sql immutable set search_path = '' as $$
  select case when c ? 'sealed' then c else jsonb_build_object('sealed', true, 'action',
    case when coalesce(c -> 'old', 'null') in ('null', '""', '{}', '[]') then 'set'
         when coalesce(c -> 'new', 'null') in ('null', '""', '{}', '[]') then 'removed'
         else 'changed' end) end $$;

-- masks the given keys (and "<key>.*") of a changes object
create function app.mask_changes(changes jsonb, keys text[]) returns jsonb language sql immutable set search_path = '' as $$
  select coalesce(jsonb_object_agg(k, case when k = any (keys) or split_part(k, '.', 1) = any (keys) then app.mask_change(v) else v end), '{}')
  from jsonb_each(coalesce(changes, '{}')) e(k, v) $$;

-- which fields of a table are sensitive (stored encrypted)
create function app.sealed_fields(tbl text) returns text[] language sql immutable set search_path = '' as $$
  select case tbl when 'person_details' then array['data']
                  when 'event_registrations' then array['diet', 'allergies', 'answers']
                  when 'sepa_runs' then array['xml']
                  else array[]::text[] end $$;

-- the activity log keeps for person_details which fields changed, not their values
create function app.mask_activity() returns trigger language plpgsql set search_path = '' as $$
declare
  c jsonb;
  fields text[];
begin
  if new.area = 'person_details' and new.changes ? 'data' then
    c := new.changes -> 'data';
    select array_agg(k order by k) into fields from (
      select jsonb_object_keys(coalesce(case when jsonb_typeof(c -> 'old') = 'object' then c -> 'old' end, '{}')
                               || coalesce(case when jsonb_typeof(c -> 'new') = 'object' then c -> 'new' end, '{}')) k) s
    where (c -> 'old' -> k) is distinct from (c -> 'new' -> k);
    new.changes := jsonb_set(new.changes, '{data}', app.mask_change(c) || jsonb_build_object('fields', coalesce(to_jsonb(fields), '[]')));
  end if;
  if cardinality(app.sealed_fields(new.area)) > 0 then
    new.changes := app.mask_changes(new.changes, app.sealed_fields(new.area));
  end if;
  return new;
end $$;
create trigger mask before insert on public.activity_log for each row execute function app.mask_activity();

create function app.mask_audit() returns trigger language plpgsql set search_path = '' as $$
begin
  if cardinality(app.sealed_fields(new.source)) > 0 then
    new.changes := app.mask_changes(new.changes, app.sealed_fields(new.source));
  end if;
  return new;
end $$;
create trigger mask before insert on public.audit_log for each row execute function app.mask_audit();
revoke execute on function app.mask_activity(), app.mask_audit() from anon, authenticated, public;

-- what was logged before
update public.audit_log set changes = app.mask_changes(changes, app.sealed_fields(source))
where cardinality(app.sealed_fields(source)) > 0;
update public.activity_log set changes = case when area = 'person_details' and changes ? 'data'
    then jsonb_set(changes, '{data}', app.mask_change(changes -> 'data') || jsonb_build_object('fields', (
      select coalesce(jsonb_agg(k order by k), '[]') from jsonb_object_keys(
        coalesce(case when jsonb_typeof(changes -> 'data' -> 'old') = 'object' then changes -> 'data' -> 'old' end, '{}')
        || coalesce(case when jsonb_typeof(changes -> 'data' -> 'new') = 'object' then changes -> 'data' -> 'new' end, '{}')) k)))
    else app.mask_changes(changes, app.sealed_fields(area)) end
where cardinality(app.sealed_fields(area)) > 0;

-- ---------------------------------------------------------------------------------------------
-- 3. a deleted person: the activity log keeps who did what when (for its year), not the values
-- ---------------------------------------------------------------------------------------------
create function app.forget_person_activity() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  update public.activity_log set changes = '{}'::jsonb
  where organization_id = old.organization_id and changes <> '{}'::jsonb
    and ((area = 'persons' and row_id = old.id::text) or refs ->> 'person_id' = old.id::text);
  return null;
end $$;
revoke execute on function app.forget_person_activity() from anon, authenticated, public;
-- after zz_activity (triggers run in name order), so the delete entry itself loses its values too
create trigger zzz_forget_activity after delete on public.persons for each row execute function app.forget_person_activity();

-- the log of administrators' actions on logins is kept a year as well
create or replace function public.log_sign_in(org uuid) returns void language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null or not app.is_member(org) then
    return;
  end if;
  perform app.log_event(org, auth.uid(), 'sign_in', 'account',
    coalesce((select nullif(a.name, '') from public.accounts a where a.id = auth.uid()), ''));
  delete from public.activity_log where organization_id = org and at < now() - interval '365 days';
  delete from public.login_log where organization_id = org and at < now() - interval '365 days';
end $$;

-- ---------------------------------------------------------------------------------------------
-- 4. storage limitation. Settings in organizations.settings -> 'privacy':
--    health_months (former members' health data and emergency contacts, after member_until; default 3),
--    bank_months (former members' bank data, after member_until and the last debit; default 14, the SEPA minimum),
--    registration_months (diet, allergies and answers of registrations, after the event; default 3),
--    auto (sms-api deletes what is due every night), policy_url, imprint_url, contact
-- ---------------------------------------------------------------------------------------------
create function app.privacy_months(org uuid, key text, fallback integer) returns integer
language sql stable security definer set search_path = '' as $$
  select greatest(0, coalesce((select (o.settings -> 'privacy' ->> key)::integer from public.organizations o where o.id = org), fallback)) $$;

create function app.retention_candidates(org uuid)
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
    and (r.diet <> '' or r.allergies <> '' or r.answers <> '{}'::jsonb) $$;
revoke execute on function app.retention_candidates(uuid) from anon, authenticated, public;

-- what is due, for Verwaltung → Datenschutz
create function public.retention_overview(org uuid) returns table (kind text, count integer, items jsonb)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not app.can(org, 'org.admin') then
    raise exception 'Dafür fehlt dir die Berechtigung.' using errcode = '42501';
  end if;
  return query
    select k.kind, count(c.id)::integer,
           coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'label', c.label, 'since', c.since) order by c.since, c.label)
                    filter (where c.id is not null), '[]')
    from (values ('former_health'), ('former_bank'), ('registration_health')) k(kind)
    left join app.retention_candidates(org) c on c.kind = k.kind
    group by k.kind;
end $$;
revoke execute on function public.retention_overview(uuid) from anon, public;
grant execute on function public.retention_overview(uuid) to authenticated;

-- deletes what is due (kinds: null = all); one entry in the activity log instead of one per row
create function public.apply_retention(org uuid, kinds text[] default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  result jsonb := '{}'::jsonb;
  n integer;
  skip text := current_setting('app.skip_activity', true);
begin
  if not (coalesce(auth.role(), '') in ('', 'service_role') or app.can(org, 'org.admin')) then
    raise exception 'Dafür fehlt dir die Berechtigung.' using errcode = '42501';
  end if;
  create temp table if not exists pg_temp.due on commit drop as select * from app.retention_candidates(org) limit 0;
  delete from pg_temp.due;
  insert into pg_temp.due select * from app.retention_candidates(org) c where kinds is null or c.kind = any (kinds);
  perform set_config('app.skip_activity', 'on', true);

  delete from public.person_details d using pg_temp.due x where x.kind = 'former_health' and d.person_id = x.id and d.section = 'health';
  delete from public.emergency_contacts c using pg_temp.due x where x.kind = 'former_health' and c.person_id = x.id;
  select count(*) into n from pg_temp.due where kind = 'former_health';
  result := result || jsonb_build_object('former_health', n);

  delete from public.person_details d using pg_temp.due x where x.kind = 'former_bank' and d.person_id = x.id and d.section = 'bank';
  select count(*) into n from pg_temp.due where kind = 'former_bank';
  result := result || jsonb_build_object('former_bank', n);

  update public.event_registrations r set diet = '', allergies = '', answers = '{}'::jsonb
  from pg_temp.due x where x.kind = 'registration_health' and r.id = x.id;
  select count(*) into n from pg_temp.due where kind = 'registration_health';
  result := result || jsonb_build_object('registration_health', n);

  perform set_config('app.skip_activity', coalesce(skip, ''), true);
  if (select sum(v::integer) from jsonb_each_text(result) e(k, v)) > 0 then
    perform app.log_event(org, auth.uid(), 'privacy.retention', 'privacy', 'Fällige Daten gelöscht', result);
  end if;
  return result;
end $$;
revoke execute on function public.apply_retention(uuid, text[]) from anon, public;
grant execute on function public.apply_retention(uuid, text[]) to authenticated, service_role;

-- ---------------------------------------------------------------------------------------------
-- 5. consent and information
-- ---------------------------------------------------------------------------------------------
-- explicit consent to diet/allergies in a public registration (Art. 9 (2) a); without it they aren't stored
alter table public.registration_submissions add column health_consent_at timestamptz;

-- everything stored about a person that the caller may see (row-level security applies: security invoker), for
-- requests under Art. 15. Encrypted values come as stored; sms-api decrypts them.
create function public.person_export(person uuid) returns jsonb language plpgsql stable set search_path = '' as $$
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
    'registrations', coalesce((select jsonb_agg(jsonb_build_object('event', e.title, 'starts_at', e.starts_at, 'status', r.status,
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
  );
end $$;
revoke execute on function public.person_export(uuid) from anon, public;
grant execute on function public.person_export(uuid) to authenticated;
