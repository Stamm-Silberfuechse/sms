-- Migration 0097 (#27): Datenauskunft mit Dokumenten, Unterschriften, Fotos, Verlauf, Einsichtnahmen; Logins gelöschter Personen.
-- Rolled back.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select set_config('sms.via_api', 'on', true);  -- writes of encrypted columns as sms-api does them (#12)
select plan(11);

select app.apply_config('{"slug": "test-ausk", "name": "Stamm A", "roles": [{"key": "admin", "name": "Admin", "permissions": ["org.admin", "persons.write"]}]}');
create temp table ids (name text primary key, id uuid not null);
grant select on ids to authenticated;
insert into ids select 'org', id from organizations where slug = 'test-ausk';
create function pg_temp.id(n text) returns uuid language sql stable as $$ select id from ids where name = n $$;
create function pg_temp.sealed(t text) returns text language sql immutable as $$ select 'enc:v1:0000abcd:' || encode(convert_to(t, 'UTF8'), 'base64') $$;
create function pg_temp.as_login(sub text, roles text default '[]') returns void language sql as $$
  select set_config('request.jwt.claims', format('{"sub": "%s", "role": "authenticated", "sms": {"roles": {"test-ausk": %s}}}', sub, roles), true) $$;

insert into accounts (id, name) values ('00000000-0000-4000-8000-0000000000a1', 'Mutter'), ('00000000-0000-4000-8000-0000000000a2', 'Fremd'),
  ('00000000-0000-4000-8000-0000000000a3', 'Admin'), ('00000000-0000-4000-8000-0000000000a4', 'Leiter');
with p as (insert into persons (organization_id, first_name, last_name, account_id) values
  (pg_temp.id('org'), 'Mutter', 'A', '00000000-0000-4000-8000-0000000000a1'), (pg_temp.id('org'), 'Kind', 'A', null),
  (pg_temp.id('org'), 'Leiter', 'A', '00000000-0000-4000-8000-0000000000a4') returning first_name, id)
insert into ids select first_name, id from p;
with h as (insert into households (organization_id, name) values (pg_temp.id('org'), 'Familie A') returning id) insert into ids select 'household', id from h;
insert into household_members (organization_id, household_id, person_id, role) values
  (pg_temp.id('org'), pg_temp.id('household'), pg_temp.id('Mutter'), 'guardian'), (pg_temp.id('org'), pg_temp.id('household'), pg_temp.id('Kind'), 'child');
with t as (insert into file_tags (organization_id, name, position) values (pg_temp.id('org'), 'Erklärung', 1) returning id) insert into ids select 'tag', id from t;
insert into person_files (organization_id, person_id, tag_id, name, storage_path) values (pg_temp.id('org'), pg_temp.id('Kind'), pg_temp.id('tag'), 'Foto.pdf', 'a/b/c');
with e as (insert into events (organization_id, title, starts_at) values (pg_temp.id('org'), 'Lager', now()) returning id) insert into ids select 'event', id from e;
with s as (insert into registration_submissions (organization_id, event_id, contact_name, contact_email) values
  (pg_temp.id('org'), pg_temp.id('event'), 'Mutter A', 'm@example.invalid') returning id) insert into ids select 'sub', id from s;
insert into event_registrations (organization_id, event_id, submission_id, person_id, first_name, last_name)
  values (pg_temp.id('org'), pg_temp.id('event'), pg_temp.id('sub'), pg_temp.id('Kind'), 'Kind', 'A');
insert into registration_signatures (organization_id, submission_id, image, signed_name, consent_version)
  values (pg_temp.id('org'), pg_temp.id('sub'), pg_temp.sealed('png'), 'Mutter A', '1');
insert into person_clearances (organization_id, person_id, checked_on, certificate_date) values (pg_temp.id('org'), pg_temp.id('Leiter'), current_date, current_date - 10);
update persons set nickname = 'Kiki' where id = pg_temp.id('Kind');

-- 1. the family gets the parts its row-level security would hide (documents need documents.read)
set local role authenticated;
select pg_temp.as_login('00000000-0000-4000-8000-0000000000a1');
select is((select count(*)::int from person_files), 0, 'the mother cannot read documents directly');
select is((select person_export(pg_temp.id('Kind')) -> 'documents' -> 0 ->> 'name'), 'Foto.pdf', 'but the data export lists her child''s document');
select is((select person_export(pg_temp.id('Kind')) -> 'signatures' -> 0 ->> 'signed_name'), 'Mutter A', 'and the signature under the registration');
select ok((select jsonb_array_length(person_export(pg_temp.id('Kind')) -> 'changes')) >= 1, 'and the change history');
select is((select person_export(pg_temp.id('Leiter')) -> 'documents'), null, 'no extras for a person she does not act for');
select pg_temp.as_login('00000000-0000-4000-8000-0000000000a4');
select is((select person_export(pg_temp.id('Leiter')) -> 'clearances' -> 0 ->> 'relevant_conviction'), 'false', 'a leader sees the record of the own inspection');
select pg_temp.as_login('00000000-0000-4000-8000-0000000000a2');
select is(app.person_export_extras(pg_temp.id('Kind')), '{}'::jsonb, 'a stranger gets nothing, even calling the helper directly');

-- 2. logins of deleted persons
reset role;
delete from persons where id = pg_temp.id('Leiter');
select is((select person_name from login_leftovers where account_id = '00000000-0000-4000-8000-0000000000a4'), 'Leiter A',
  'deleting a person with a login remembers the login');
set local role authenticated;
select pg_temp.as_login('00000000-0000-4000-8000-0000000000a3', '["admin"]');
select is((select count(*)::int from login_leftovers), 0, 'logins cannot read the list (only sms-api)');
reset role;
update persons set account_id = '00000000-0000-4000-8000-0000000000a4' where id = pg_temp.id('Kind');
select is((select count(*)::int from login_leftovers), 0, 'linking the login again clears it');
delete from persons where id = pg_temp.id('Mutter');
select is((select count(*)::int from login_leftovers where account_id = '00000000-0000-4000-8000-0000000000a1'), 1,
  'the mother''s login is remembered too (no other person, no household login)');

select * from finish();
rollback;
