-- Führungszeugnis (#229): keine Kopien mehr, nur noch die Einsichtnahme (§ 72a Abs. 5 SGB VIII): dass eingesehen wurde, das Datum des
-- Zeugnisses, ob eine einschlägige Verurteilung vorliegt. Löschung sechs Monate nach Ende der Tätigkeit (Art. 10 DSGVO).

-- the tag is no longer offered; an existing one without files goes (one with files stays until the administration has dealt with them)
create or replace function app.seed_file_tags(org uuid) returns void language sql as $$
  insert into public.file_tags (organization_id, name, position) values (org, 'Foto-Einverständniserklärung', 1)
  on conflict do nothing $$;
delete from public.file_tags t where t.name = 'Führungszeugnis'
  and not exists (select 1 from public.person_files f where f.tag_id = t.id);

create table public.person_clearances (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  person_id uuid not null,
  checked_on date not null,
  certificate_date date not null,
  relevant_conviction boolean not null default false,
  review_on date,
  checked_by uuid default auth.uid(),
  note text not null default '' check (length(note) <= 500),
  created_at timestamptz not null default now(),
  foreign key (organization_id, person_id) references public.persons (organization_id, id) on delete cascade
);
create index person_clearances_person on public.person_clearances (person_id, checked_on desc);
alter table public.person_clearances enable row level security;
create policy read on public.person_clearances for select to authenticated using (app.can(organization_id, 'documents.read'));
create policy write on public.person_clearances for all to authenticated
  using (app.can(organization_id, 'documents.write')) with check (app.can(organization_id, 'documents.write'));
create trigger zz_activity after insert or update or delete on public.person_clearances for each row execute function app.log_activity();

-- retention: six months after the end of the activity (a former member's end date)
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
    and exists (select 1 from public.person_clearances c where c.person_id = p.id) $$;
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
    from (values ('former_health'), ('former_bank'), ('registration_health'), ('former_clearance')) k(kind)
    left join app.retention_candidates(org) c on c.kind = k.kind
    group by k.kind;
end $$;

create or replace function public.apply_retention(org uuid, kinds text[] default null) returns jsonb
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

  delete from public.person_clearances c using pg_temp.due x where x.kind = 'former_clearance' and c.person_id = x.id;
  select count(*) into n from pg_temp.due where kind = 'former_clearance';
  result := result || jsonb_build_object('former_clearance', n);

  perform set_config('app.skip_activity', coalesce(skip, ''), true);
  if (select sum(v::integer) from jsonb_each_text(result) e(k, v)) > 0 then
    perform app.log_event(org, auth.uid(), 'privacy.retention', 'privacy', 'Fällige Daten gelöscht', result);
  end if;
  return result;
end $$;
revoke execute on function public.apply_retention(uuid, text[]) from anon, public;
grant execute on function public.apply_retention(uuid, text[]) to authenticated, service_role;
