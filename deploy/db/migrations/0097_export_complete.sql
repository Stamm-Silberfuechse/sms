-- Datenauskunft vollständig, Logins gelöschter Personen (#27, Folge von #10).
--   1. person_export() enthält zusätzlich Dokumente (Angaben zur Datei), Unterschriften (sms-api entschlüsselt sie), Fotos mit
--      Markierung, den Änderungsverlauf und Einsichtnahmen in Führungszeugnisse. Diese Teile liest eine Hilfsfunktion mit den Rechten
--      der Datenbank, aber nur für die eigene Familie und die Mitgliederverwaltung (wie die Datenauskunft selbst).
--   2. Wird eine Person mit Login gelöscht, merkt sich die Organisation den Login: unter Verwaltung → Zugänge steht er dann als
--      „Person gelöscht“, bis er neu verknüpft oder als erledigt markiert ist. Löschen kann ihn nur die Authentik-Administration.

create function app.person_export_extras(person uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  org uuid;
begin
  select p.organization_id into org from public.persons p where p.id = person;
  if org is null or not (app.can_act_for(person) or app.can(org, 'persons.write')) then
    return '{}'::jsonb;
  end if;
  return jsonb_build_object(
    'documents', coalesce((select jsonb_agg(jsonb_build_object('name', f.name, 'tag', t.name, 'type', f.mime_type, 'size', f.size,
                             'created_at', f.created_at) order by f.created_at)
                           from public.person_files f left join public.file_tags t on t.id = f.tag_id where f.person_id = person), '[]'),
    'signatures', coalesce((select jsonb_agg(jsonb_build_object('event', e.title, 'submission_id', g.submission_id, 'signed_name', g.signed_name,
                              'signed_at', g.signed_at, 'consent_version', g.consent_version, 'image', g.image) order by g.signed_at)
                            from public.registration_signatures g
                            join public.registration_submissions s on s.id = g.submission_id
                            join public.events e on e.id = s.event_id
                            where g.submission_id in (select r.submission_id from public.event_registrations r where r.person_id = person)), '[]'),
    'photo_tags', coalesce((select jsonb_agg(jsonb_build_object('gallery', g.title, 'photo_id', ph.id, 'taken_at', ph.taken_at,
                              'tagged_at', f.created_at, 'confirmed', f.confirmed) order by ph.taken_at nulls last)
                            from public.photo_faces f
                            join public.gallery_photos ph on ph.id = f.photo_id
                            join public.galleries g on g.id = ph.gallery_id
                            where f.person_id = person), '[]'),
    'changes', coalesce((select jsonb_agg(jsonb_build_object('at', a.at, 'source', a.source, 'section', a.section, 'action', a.action,
                           'changes', a.changes) order by a.at)
                         from public.audit_log a where a.subject_id = person), '[]'),
    'clearances', coalesce((select jsonb_agg(jsonb_build_object('checked_on', c.checked_on, 'certificate_date', c.certificate_date,
                              'relevant_conviction', c.relevant_conviction, 'review_on', c.review_on) order by c.checked_on)
                            from public.person_clearances c where c.person_id = person), '[]'));
end $$;
revoke execute on function app.person_export_extras(uuid) from anon, public;
grant execute on function app.person_export_extras(uuid) to authenticated;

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
  ) || app.person_export_extras(person);
end $$;

-- 2. logins whose person was deleted
create table public.login_leftovers (
  organization_id uuid not null references public.organizations on delete cascade,
  account_id uuid not null,
  person_name text not null default '',
  deleted_at timestamptz not null default now(),
  primary key (organization_id, account_id)
);
alter table public.login_leftovers enable row level security;  -- only sms-api (service role) reads it

create function app.remember_login_leftover() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if old.account_id is not null
     and not exists (select 1 from public.persons p where p.organization_id = old.organization_id and p.account_id = old.account_id and p.id <> old.id)
     and not exists (select 1 from public.household_logins l where l.organization_id = old.organization_id and l.account_id = old.account_id) then
    insert into public.login_leftovers (organization_id, account_id, person_name)
    values (old.organization_id, old.account_id, old.first_name || ' ' || old.last_name)
    on conflict (organization_id, account_id) do update set person_name = excluded.person_name, deleted_at = now();
  end if;
  return null;
end $$;
revoke execute on function app.remember_login_leftover() from anon, authenticated, public;
create trigger remember_login_leftover after delete on public.persons for each row execute function app.remember_login_leftover();

-- linked again: no longer a leftover
create function app.forget_login_leftover() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.account_id is not null then
    delete from public.login_leftovers l where l.organization_id = new.organization_id and l.account_id = new.account_id;
  end if;
  return null;
end $$;
revoke execute on function app.forget_login_leftover() from anon, authenticated, public;
create trigger forget_login_leftover after insert or update of account_id on public.persons
  for each row execute function app.forget_login_leftover();
create trigger forget_login_leftover after insert on public.household_logins
  for each row execute function app.forget_login_leftover();
