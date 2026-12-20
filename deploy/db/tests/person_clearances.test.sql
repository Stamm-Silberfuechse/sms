-- Führungszeugnis (#229): Einsichtnahme statt Kopie; nur mit documents.read/write; Löschung sechs Monate nach Ende der Tätigkeit. Rolled back.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select plan(7);

select app.apply_config('{"slug": "test-clr", "name": "Stamm C", "groups": [{"name": "Stamm C"}],
  "roles": [{"key": "reader", "name": "Leser", "permissions": ["documents.read"]},
            {"key": "writer", "name": "Schreiber", "permissions": ["documents.write"]},
            {"key": "member", "name": "Mitglieder", "permissions": ["persons.read"]}]}');
create temp table ids (name text primary key, id uuid not null);
grant select on ids to authenticated;
insert into ids select 'org', id from organizations where slug = 'test-clr';
create function pg_temp.id(n text) returns uuid language sql stable as $$ select id from ids where name = n $$;
with p as (insert into persons (organization_id, first_name, last_name, status, member_until) values
  (pg_temp.id('org'), 'Alt', 'C', 'former', current_date - 200), (pg_temp.id('org'), 'Neu', 'C', 'former', current_date - 30),
  (pg_temp.id('org'), 'Aktiv', 'C', 'active', null) returning first_name, id)
insert into ids select first_name, id from p;
insert into accounts (id, name, email) values ('00000000-0000-4000-8000-0000000000b2', 'Leser', 'l@example.org'),
  ('00000000-0000-4000-8000-0000000000b3', 'Schreiber', 's@example.org'), ('00000000-0000-4000-8000-0000000000b4', 'Normal', 'n@example.org');
insert into person_clearances (organization_id, person_id, checked_on, certificate_date)
  select pg_temp.id('org'), id, current_date - 300, current_date - 320 from ids where name in ('Alt', 'Neu', 'Aktiv');

select is((select count(*)::int from app.retention_candidates(pg_temp.id('org')) where kind = 'former_clearance'), 1, 'only the one who left more than six months ago is due');
select is((select label from app.retention_candidates(pg_temp.id('org')) where kind = 'former_clearance'), 'Alt C', 'and it is the right person');

set local role authenticated;
select set_config('request.jwt.claims', '{"sub": "00000000-0000-4000-8000-0000000000b2", "role": "authenticated", "sms": {"roles": {"test-clr": ["reader"]}}}', true);
select is((select count(*)::int from person_clearances), 3, 'documents.read sees the records');
select throws_ok($$insert into person_clearances (organization_id, person_id, checked_on, certificate_date)
  values (pg_temp.id('org'), pg_temp.id('Alt'), current_date, current_date)$$, '42501', null, 'reading is not writing');
select set_config('request.jwt.claims', '{"sub": "00000000-0000-4000-8000-0000000000b4", "role": "authenticated", "sms": {"roles": {"test-clr": ["member"]}}}', true);
select is((select count(*)::int from person_clearances), 0, 'others see nothing');
select set_config('request.jwt.claims', '{"sub": "00000000-0000-4000-8000-0000000000b3", "role": "authenticated", "sms": {"roles": {"test-clr": ["writer"]}}}', true);
select lives_ok($$insert into person_clearances (organization_id, person_id, checked_on, certificate_date, relevant_conviction)
  values (pg_temp.id('org'), pg_temp.id('Aktiv'), current_date, current_date - 10, false)$$, 'documents.write records an inspection');
reset role;
select set_config('request.jwt.claims', '{"role": "service_role"}', true);
select is((select (public.apply_retention(pg_temp.id('org'), array['former_clearance'])) ->> 'former_clearance'), '1', 'the due record is deleted');

select * from finish();
rollback;
