-- Verschlüsselte Spalten schreibt nur sms-api (#12): Logins können kein Chiffrat in eine Zeile kopieren. Rolled back.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select plan(7);

select app.apply_config('{"slug": "test-sw", "name": "Stamm W", "roles": [{"key": "admin", "name": "Admin", "permissions": ["persons.write", "health.write", "registrations.write"]}]}');
create temp table ids (name text primary key, id uuid not null);
grant select on ids to authenticated;
insert into ids select 'org', id from organizations where slug = 'test-sw';
create function pg_temp.id(n text) returns uuid language sql stable as $$ select id from ids where name = n $$;
insert into accounts (id, name) values ('00000000-0000-4000-8000-0000000000d1', 'Mutter'), ('00000000-0000-4000-8000-0000000000d2', 'Admin');
with p as (insert into persons (organization_id, first_name, last_name, account_id) values
  (pg_temp.id('org'), 'Mutter', 'W', '00000000-0000-4000-8000-0000000000d1'), (pg_temp.id('org'), 'Kind', 'W', null), (pg_temp.id('org'), 'Fremd', 'W', null)
  returning first_name, id) insert into ids select first_name, id from p;
with h as (insert into households (organization_id, name) values (pg_temp.id('org'), 'Familie W') returning id) insert into ids select 'household', id from h;
insert into household_members (organization_id, household_id, person_id, role) values
  (pg_temp.id('org'), pg_temp.id('household'), pg_temp.id('Mutter'), 'guardian'), (pg_temp.id('org'), pg_temp.id('household'), pg_temp.id('Kind'), 'child');
-- someone else's health data, as sms-api stored it
insert into person_details (organization_id, person_id, section, data) values
  (pg_temp.id('org'), pg_temp.id('Fremd'), 'health', '{"allergies": "enc:v2:0000abcd:AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=="}'),
  (pg_temp.id('org'), pg_temp.id('Kind'), 'health', '{}');
with e as (insert into events (organization_id, title, starts_at) values (pg_temp.id('org'), 'Lager', now()) returning id) insert into ids select 'event', id from e;
with s as (insert into registration_submissions (organization_id, event_id, contact_name, contact_email) values
  (pg_temp.id('org'), pg_temp.id('event'), 'Mutter W', 'm@example.invalid') returning id) insert into ids select 'sub', id from s;
with r as (insert into event_registrations (organization_id, event_id, submission_id, person_id, first_name, last_name)
  values (pg_temp.id('org'), pg_temp.id('event'), pg_temp.id('sub'), pg_temp.id('Kind'), 'Kind', 'W') returning id) insert into ids select 'reg', id from r;

set local role authenticated;
select set_config('request.jwt.claims', '{"sub": "00000000-0000-4000-8000-0000000000d1", "role": "authenticated", "sms": {"roles": {}}}', true);
select throws_ok($$update person_details set data = '{"allergies": "enc:v2:0000abcd:AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=="}' where person_id = pg_temp.id('Kind')$$,
  '42501', null, 'a parent cannot write the encrypted health data directly (PATCH via PostgREST)');

select set_config('request.jwt.claims', '{"sub": "00000000-0000-4000-8000-0000000000d2", "role": "authenticated", "sms": {"roles": {"test-sw": ["admin"]}}}', true);
select throws_ok($$update person_details set data = (select data from person_details where person_id = pg_temp.id('Fremd')) where person_id = pg_temp.id('Kind')$$,
  '42501', null, 'not even with health.write: copying another person''s ciphertext is refused');
select throws_ok($$insert into person_details (organization_id, person_id, section, data) values (pg_temp.id('org'), pg_temp.id('Mutter'), 'bank', '{"iban": "enc:v2:0000abcd:AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=="}')$$,
  '42501', null, 'nor inserting');
select throws_ok($$update event_registrations set diet = 'enc:v2:0000abcd:AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA==' where id = pg_temp.id('reg')$$,
  '42501', null, 'nor the diet of a registration');
select lives_ok($$update event_registrations set attended = true where id = pg_temp.id('reg')$$, 'other columns of a registration stay writable');

-- sms-api sets the marker for its own writes (db.js, asUser); row-level security still applies
select set_config('sms.via_api', 'on', true);
select lives_ok($$update person_details set data = '{"allergies": "enc:v2:0000abcd:AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=="}' where person_id = pg_temp.id('Kind')$$,
  'sms-api writes them for the user');
select is((select count(*)::int from person_details where person_id = pg_temp.id('Kind') and data <> '{}'), 1, 'and the value is stored');

select * from finish();
rollback;
