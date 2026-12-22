-- Gesundheitsdaten nur nach Bedarf (#248): Führungsrunde ohne health.*, Lagerleitung mit zeitlich begrenztem Recht, Kassenwart ohne Zugriff.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select set_config('sms.via_api', 'on', true);  -- writes of encrypted columns as sms-api does them (#12)
select plan(14);

select app.apply_config('{"slug": "test-h", "name": "Stamm H",
  "roles": [{"key": "fr", "name": "Führungsrunde", "permissions": ["persons.read", "groups.read", "events.write"]},
            {"key": "kasse", "name": "Kassenwart", "permissions": ["persons.read", "bank.write", "fees.write"]},
            {"key": "stafue", "name": "Stammesführung", "permissions": ["org.admin", "persons.write", "health.write"]}],
  "group_kinds": [{"key": "sippe", "name": "Sippe"}],
  "groups": [{"name": "Stamm H", "children": [{"name": "Sippe Eigene", "kind": "sippe"}, {"name": "Sippe Fremde", "kind": "sippe"}]}]}');
create temp table ids (name text primary key, id uuid not null);
grant select on ids to authenticated;
create function pg_temp.id(n text) returns uuid language sql stable as $$ select id from ids where name = n $$;
insert into ids select 'org', id from organizations where slug = 'test-h';
insert into ids select 'eigene', id from groups where name = 'Sippe Eigene';
insert into ids select 'fremde', id from groups where name = 'Sippe Fremde';
insert into accounts (id, email) values
  ('00000000-0000-4000-8000-0000000000c1', 'fr@example.org'), ('00000000-0000-4000-8000-0000000000c2', 'kasse@example.org'),
  ('00000000-0000-4000-8000-0000000000c3', 'sf@example.org'), ('00000000-0000-4000-8000-0000000000c4', 'lager@example.org');
with p as (insert into persons (organization_id, first_name, last_name, account_id) values
  (pg_temp.id('org'), 'Fritz', 'Runde', '00000000-0000-4000-8000-0000000000c1'),
  (pg_temp.id('org'), 'Kai', 'Kasse', '00000000-0000-4000-8000-0000000000c2'),
  (pg_temp.id('org'), 'Stefan', 'Stafue', '00000000-0000-4000-8000-0000000000c3'),
  (pg_temp.id('org'), 'Lara', 'Lager', '00000000-0000-4000-8000-0000000000c4'),
  (pg_temp.id('org'), 'Eigen', 'Kind', null), (pg_temp.id('org'), 'Fremd', 'Kind', null), (pg_temp.id('org'), 'Reg', 'Kind', null),
  (pg_temp.id('org'), 'Weit', 'Weg', null)
  returning first_name, id)
insert into ids select first_name, id from p;
insert into group_memberships (organization_id, group_id, person_id, function) values
  (pg_temp.id('org'), pg_temp.id('eigene'), pg_temp.id('Fritz'), 'leader'),
  (pg_temp.id('org'), pg_temp.id('eigene'), pg_temp.id('Eigen'), 'member'),
  (pg_temp.id('org'), pg_temp.id('fremde'), pg_temp.id('Fremd'), 'member');
insert into person_details (organization_id, person_id, section, data)
  select pg_temp.id('org'), id, 'health', '{"allergies": "enc:v1:00000000:bnVlc3Nl"}' from ids where name in ('Eigen', 'Fremd', 'Reg', 'Weit');
insert into emergency_contacts (organization_id, person_id, name, phone) select pg_temp.id('org'), id, 'Mama', '1' from ids where name in ('Fremd', 'Reg');
with e as (insert into events (organization_id, title, starts_at, ends_at) values (pg_temp.id('org'), 'Sommerlager', now() - interval '2 days', now() + interval '5 days') returning id)
insert into ids select 'lager', id from e;
insert into event_groups (organization_id, event_id, group_id) values (pg_temp.id('org'), pg_temp.id('lager'), pg_temp.id('fremde'));
with s as (insert into registration_submissions (organization_id, event_id, contact_name, contact_email) values (pg_temp.id('org'), pg_temp.id('lager'), 'Mama', 'm@example.org') returning id)
insert into event_registrations (organization_id, event_id, submission_id, person_id, first_name, last_name, status)
  select pg_temp.id('org'), pg_temp.id('lager'), s.id, pg_temp.id('Reg'), 'Reg', 'Kind', 'registered' from s;
with e as (insert into events (organization_id, title, starts_at, ends_at) values (pg_temp.id('org'), 'Altes Lager', now() - interval '30 days', now() - interval '20 days') returning id)
insert into ids select 'alt', id from e;
insert into event_groups (organization_id, event_id, group_id) values (pg_temp.id('org'), pg_temp.id('alt'), pg_temp.id('fremde'));

set local role authenticated;
-- Führungsrunde: nur die geleitete Gruppe
select set_config('request.jwt.claims', '{"sub": "00000000-0000-4000-8000-0000000000c1", "role": "authenticated", "sms": {"roles": {"test-h": ["fr"]}}}', true);
select is((select count(*)::int from person_details where section = 'health'), 1, 'Führungsrunde sieht Gesundheitsdaten nur der geleiteten Gruppe');
select is((select count(*)::int from emergency_contacts), 0, 'und keine fremden Notfallkontakte');
select throws_ok(format($$insert into event_health_access (organization_id, event_id, person_id) values (%L, %L, %L)$$,
  pg_temp.id('org'), pg_temp.id('lager'), pg_temp.id('Fritz')), '42501', null, 'die Führungsrunde kann sich das Fahrtenrecht nicht selbst geben');
-- Kassenwart: Namen ja, Gesundheit nein
select set_config('request.jwt.claims', '{"sub": "00000000-0000-4000-8000-0000000000c2", "role": "authenticated", "sms": {"roles": {"test-h": ["kasse"]}}}', true);
select is((select count(*)::int from person_details where section = 'health'), 0, 'Kassenwart sieht keine Gesundheitsdaten');
select is((select count(*)::int from emergency_contacts), 0, 'und keine Notfallkontakte');
-- Stammesführung vergibt das Recht
select set_config('request.jwt.claims', '{"sub": "00000000-0000-4000-8000-0000000000c3", "role": "authenticated", "sms": {"roles": {"test-h": ["stafue"]}}}', true);
select lives_ok(format($$insert into event_health_access (organization_id, event_id, person_id) values (%L, %L, %L)$$,
  pg_temp.id('org'), pg_temp.id('lager'), pg_temp.id('Lara')), 'die Stammesführung vergibt das Recht für einen Termin');
select lives_ok(format($$insert into event_health_access (organization_id, event_id, person_id) values (%L, %L, %L)$$,
  pg_temp.id('org'), pg_temp.id('alt'), pg_temp.id('Weit')), 'auch für einen vergangenen Termin (wirkt dann nicht mehr)');
-- Lagerleitung: nur die Teilnehmenden dieses Termins
select set_config('request.jwt.claims', '{"sub": "00000000-0000-4000-8000-0000000000c4", "role": "authenticated", "sms": {"roles": {}}}', true);
select results_eq($$select person_id from person_details where section = 'health' order by person_id$$,
  format($$select unnest(array(select id from ids where name in ('Fremd', 'Reg') order by id))$$)::text,
  'Lagerleitung sieht die Gesundheitsdaten der Angemeldeten und der Gruppen des Termins, sonst niemand');
select is((select count(*)::int from emergency_contacts), 2, 'und deren Notfallkontakte');
select throws_ok(format($$insert into person_details (organization_id, person_id, section, data) values (%L, %L, 'health', '{}')$$,
  pg_temp.id('org'), pg_temp.id('Weit')), '42501', null, 'nur lesen, nicht ändern');
select is((select count(*)::int from event_health_access), 1, 'die Lagerleitung sieht die eigene Freigabe');
-- abgelaufen
select set_config('request.jwt.claims', '{"sub": "00000000-0000-4000-8000-0000000000c3", "role": "authenticated", "sms": {"roles": {"test-h": ["stafue"]}}}', true);
reset role;
update events set ends_at = now() - interval '8 days', starts_at = now() - interval '10 days' where id = pg_temp.id('lager');
set local role authenticated;
select set_config('request.jwt.claims', '{"sub": "00000000-0000-4000-8000-0000000000c4", "role": "authenticated", "sms": {"roles": {}}}', true);
select is((select count(*)::int from person_details where section = 'health'), 0, 'sieben Tage nach dem Ende des Termins ist das Recht erloschen');
select set_config('request.jwt.claims', '{"sub": "00000000-0000-4000-8000-0000000000c1", "role": "authenticated", "sms": {"roles": {"test-h": ["fr"]}}}', true);
select is((select count(*)::int from event_health_access), 0, 'Führungsrunde sieht die Freigaben nicht');
select is((select count(*)::int from person_details where section = 'health' and person_id = pg_temp.id('Reg')), 0, 'und auch die Angemeldeten eines Lagers nicht');

select * from finish();
rollback;
