-- Gesundheitsdaten nur nach Bedarf (#248). Die Rolle Führungsrunde braucht kein organisationsweites health.*: Wer eine Gruppe
-- leitet, sieht deren Gesundheitsdaten und Notfallkontakte ohnehin (app.leads_person). Für Fahrten und Lager vergibt die Stammesführung
-- (Recht health.write) einer Person die Einsicht in die Gesundheitsdaten der Teilnehmenden eines Termins. Das Recht gilt nur für diesen
-- Termin und endet sieben Tage nach seinem Ende; es erlaubt nur zu lesen, nicht zu ändern.
-- Teilnehmende = Angemeldete (Status "angemeldet", mit Mitgliedseintrag) und Mitglieder der Gruppen des Termins samt Untergruppen,
-- wie bei der Live-Ansicht (app.in_feed_audience).
create table public.event_health_access (
  organization_id uuid not null,
  event_id uuid not null,
  person_id uuid not null,                           -- wer die Daten sehen darf (z. B. die Lagerleitung)
  granted_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  primary key (event_id, person_id),
  foreign key (organization_id, event_id) references public.events (organization_id, id) on delete cascade,
  foreign key (organization_id, person_id) references public.persons (organization_id, id) on delete cascade
);
create index event_health_access_person on public.event_health_access (person_id);
alter table public.event_health_access enable row level security;
create policy read on public.event_health_access for select to authenticated
  using (app.can(organization_id, 'health.write') or person_id in (select app.my_person_ids()));
create policy write on public.event_health_access for all to authenticated
  using (app.can(organization_id, 'health.write')) with check (app.can(organization_id, 'health.write'));
create trigger zz_activity after insert or update or delete on public.event_health_access for each row execute function app.log_activity();

-- the persons whose health data the current login may read because of a trip right that is still valid
create function app.event_health_person_ids() returns setof uuid language sql stable security definer set search_path = '' as $$
  select r.person_id
  from public.event_health_access a
  join public.events e on e.id = a.event_id
  join public.event_registrations r on r.event_id = e.id and r.status = 'registered' and r.person_id is not null
  where a.person_id in (select app.my_person_ids())
    and now() <= coalesce(e.ends_at, e.starts_at) + interval '7 days'
  union
  select m.person_id
  from public.event_health_access a
  join public.events e on e.id = a.event_id
  join public.event_groups eg on eg.event_id = e.id
  join public.group_memberships m on m.group_id in (select app.group_subtree(eg.group_id))
  where a.person_id in (select app.my_person_ids())
    and now() <= coalesce(e.ends_at, e.starts_at) + interval '7 days' $$;
grant execute on function app.event_health_person_ids() to authenticated, service_role;

create or replace function app.can_section(org uuid, person uuid, sec public.field_section) returns boolean
language sql stable security definer set search_path = '' as $$
  select case sec
    when 'general' then app.can_read_person(org, person)
    when 'health' then app.can(org, 'health.read') or app.can_act_for(person) or app.leads_person(person)
                       or person in (select app.event_health_person_ids())
    when 'bank' then app.can(org, 'bank.read') or app.can_act_for(person)
  end $$;
