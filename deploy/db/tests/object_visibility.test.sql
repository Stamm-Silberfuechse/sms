-- Migration 0093 (#246): Dateien von Terminen und Galerien sind nur sichtbar, wenn der Termin bzw. die Galerie es ist. Rolled back.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select set_config('sms.via_api', 'on', true);  -- writes of encrypted columns as sms-api does them (#12)
select plan(7);

select app.apply_config('{"slug": "test-ef", "name": "Stamm A",
  "roles": [{"key": "events", "name": "Termine", "permissions": ["events.write"]}, {"key": "kasse", "name": "Kasse", "permissions": ["fees.write"]}],
  "calendars": [{"key": "fahrten", "name": "Fahrten"}],
  "group_kinds": [{"key": "trupp", "name": "Trupp"}, {"key": "sippe", "name": "Sippe"}],
  "groups": [{"name": "Stamm A", "children": [{"name": "Trupp Wölfe", "kind": "trupp", "children": [{"name": "Sippe Füchse", "kind": "sippe"}]},
                                                {"name": "Rover", "kind": "trupp"}]}]}');
create temp table ids (name text primary key, id uuid not null);
grant select, insert on ids to authenticated;
insert into ids select 'org', id from organizations where slug = 'test-ef';
create function pg_temp.id(n text) returns uuid language sql stable as $$ select id from ids where name = n $$;
create function pg_temp.as_login(sub text, roles text default '[]') returns void language sql as $$
  select set_config('request.jwt.claims', format('{"sub": "%s", "role": "authenticated", "sms": {"roles": {"test-ef": %s}}}', sub, roles), true) $$;
insert into ids select 'trupp', id from groups where name = 'Trupp Wölfe' and organization_id = pg_temp.id('org');
insert into ids select 'sippe', id from groups where name = 'Sippe Füchse' and organization_id = pg_temp.id('org');
insert into ids select 'rover', id from groups where name = 'Rover' and organization_id = pg_temp.id('org');
insert into ids select 'cal', id from calendars where key = 'fahrten' and organization_id = pg_temp.id('org');
insert into accounts (id, name) values ('00000000-0000-4000-8000-0000000000a1', 'Mama Sippe'), ('00000000-0000-4000-8000-0000000000a2', 'Mama Rover'),
  ('00000000-0000-4000-8000-0000000000a3', 'Leitung Trupp'), ('00000000-0000-4000-8000-0000000000a4', 'Termine'), ('00000000-0000-4000-8000-0000000000a5', 'Kasse'),
  ('00000000-0000-4000-8000-0000000000a6', 'Angemeldet');
with p as (insert into persons (organization_id, first_name, last_name, account_id) values
  (pg_temp.id('org'), 'Kind', 'Sippe', null), (pg_temp.id('org'), 'Mama', 'Sippe', '00000000-0000-4000-8000-0000000000a1'),
  (pg_temp.id('org'), 'Kind', 'Rover', null), (pg_temp.id('org'), 'Mama', 'Rover', '00000000-0000-4000-8000-0000000000a2'),
  (pg_temp.id('org'), 'Leitung', 'Trupp', '00000000-0000-4000-8000-0000000000a3'), (pg_temp.id('org'), 'Angemeldet', 'X', '00000000-0000-4000-8000-0000000000a6')
  returning first_name || ' ' || last_name as n, id) insert into ids select n, id from p;
insert into group_memberships (organization_id, group_id, person_id, function) values
  (pg_temp.id('org'), pg_temp.id('sippe'), pg_temp.id('Kind Sippe'), 'member'), (pg_temp.id('org'), pg_temp.id('rover'), pg_temp.id('Kind Rover'), 'member'),
  (pg_temp.id('org'), pg_temp.id('trupp'), pg_temp.id('Leitung Trupp'), 'leader');
with h as (insert into households (organization_id, name) values (pg_temp.id('org'), 'F1') returning id)
  insert into household_members (organization_id, household_id, person_id, role)
  select pg_temp.id('org'), h.id, pg_temp.id(n), r::household_role from h, (values ('Kind Sippe', 'child'), ('Mama Sippe', 'guardian')) v(n, r);
with h as (insert into households (organization_id, name) values (pg_temp.id('org'), 'F2') returning id)
  insert into household_members (organization_id, household_id, person_id, role)
  select pg_temp.id('org'), h.id, pg_temp.id(n), r::household_role from h, (values ('Kind Rover', 'child'), ('Mama Rover', 'guardian')) v(n, r);
with e as (insert into events (organization_id, calendar_id, title, starts_at) values
  (pg_temp.id('org'), pg_temp.id('cal'), 'Trupp-Fahrt', now() + interval '10 days'), (pg_temp.id('org'), pg_temp.id('cal'), 'Rover-Fahrt', now() + interval '10 days'),
  (pg_temp.id('org'), pg_temp.id('cal'), 'Stammesfest', now() + interval '10 days') returning title, id) insert into ids select title, id from e;
insert into event_groups (organization_id, event_id, group_id) values
  (pg_temp.id('org'), pg_temp.id('Trupp-Fahrt'), pg_temp.id('trupp')), (pg_temp.id('org'), pg_temp.id('Rover-Fahrt'), pg_temp.id('rover'));
with s as (insert into registration_submissions (organization_id, event_id, contact_name, contact_email)
  values (pg_temp.id('org'), pg_temp.id('Rover-Fahrt'), 'Angemeldet X', 'x@example.invalid') returning id)
insert into event_registrations (organization_id, event_id, submission_id, person_id, status, first_name, last_name)
  select pg_temp.id('org'), pg_temp.id('Rover-Fahrt'), s.id, pg_temp.id('Angemeldet X'), 'registered', 'Angemeldet', 'X' from s;


insert into galleries (organization_id, event_id, title) select pg_temp.id('org'), pg_temp.id('Rover-Fahrt'), 'Rover-Galerie';
insert into ids select 'rg', id from galleries where title = 'Rover-Galerie';
insert into storage.objects (bucket_id, name) values
  ('events', pg_temp.id('org') || '/' || pg_temp.id('Trupp-Fahrt') || '/a-plan.pdf'),
  ('events', pg_temp.id('org') || '/' || pg_temp.id('Rover-Fahrt') || '/b-plan.pdf'),
  ('events', pg_temp.id('org') || '/' || pg_temp.id('Stammesfest') || '/c-plan.pdf'),
  ('gallery', pg_temp.id('org') || '/' || pg_temp.id('rg') || '/p1.jpg'),
  ('gallery', pg_temp.id('org') || '/' || pg_temp.id('rg') || '/p1-thumb.jpg');

set local role authenticated;
select pg_temp.as_login('00000000-0000-4000-8000-0000000000a1');
select is((select count(*)::int from storage.objects where bucket_id = 'events'), 2, 'a parent sees the files of the two events it sees, not those of the Rover event');
select is((select count(*)::int from storage.objects where bucket_id = 'gallery'), 0, 'and no photo file of a gallery it can not see (thumbnails included)');
select pg_temp.as_login('00000000-0000-4000-8000-0000000000a2');
select is((select count(*)::int from storage.objects where bucket_id = 'events'), 2, 'the Rover parent sees the Rover and the Stamm-wide files');
select is((select count(*)::int from storage.objects where bucket_id = 'gallery'), 2, 'and the photo files of the Rover gallery');
select pg_temp.as_login('00000000-0000-4000-8000-0000000000a3');
select is((select count(*)::int from storage.objects where bucket_id = 'events'), 2, 'the leader of the Trupp sees the Trupp and the Stamm-wide files');
select pg_temp.as_login('00000000-0000-4000-8000-0000000000a4', '["events"]');
select is((select count(*)::int from storage.objects where bucket_id = 'events'), 3, 'events.write sees every attachment');
select pg_temp.as_login('00000000-0000-4000-8000-0000000000a6');
select is((select count(*)::int from storage.objects where bucket_id = 'events' and name like '%b-plan.pdf'), 1, 'a registered person sees the files of the event they are registered for');

select * from finish();
rollback;
