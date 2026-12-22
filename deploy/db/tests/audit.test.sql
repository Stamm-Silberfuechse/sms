-- Change history: what is recorded, who may read which section, and that deleting forgets. Rolled back.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select set_config('sms.via_api', 'on', true);  -- writes of encrypted columns as sms-api does them (#12)
select plan(18);

select app.apply_config('{"slug": "test-audit", "name": "Stamm A",
  "roles": [{"key": "w", "name": "Alles", "permissions": ["persons.write", "health.write", "bank.write", "events.write", "galleries.write"]},
            {"key": "hr", "name": "Gesundheit", "permissions": ["persons.read", "health.read"]},
            {"key": "bk", "name": "Kasse", "permissions": ["persons.read", "bank.read"]}]}');
create temp table ids (name text primary key, id uuid not null);
grant select on ids to authenticated;
insert into ids select 'org', id from organizations where slug = 'test-audit';
create function pg_temp.id(n text) returns uuid language sql stable as $$ select id from ids where name = n $$;
insert into accounts (id, name) values ('00000000-0000-4000-8000-0000000000d1', 'Schreiber'),
  ('00000000-0000-4000-8000-0000000000d2', 'Fremd');
with p as (insert into persons (organization_id, first_name, last_name, email, account_id) values
  (pg_temp.id('org'), 'Kind', 'Test', 'alt@example.invalid', null),
  (pg_temp.id('org'), 'Fremd', 'Mitglied', null, '00000000-0000-4000-8000-0000000000d2') returning first_name, id)
insert into ids select first_name, id from p;
with e as (insert into events (organization_id, title, starts_at) values (pg_temp.id('org'), 'Lager', now()) returning id)
insert into ids select 'event', id from e;
with g as (insert into galleries (organization_id, title) values (pg_temp.id('org'), 'Galerie') returning id)
insert into ids select 'gallery', id from g;
with p as (insert into gallery_photos (organization_id, gallery_id, path, thumbnail_path)
  select pg_temp.id('org'), pg_temp.id('gallery'), 'x.jpg', 'x-t.jpg' returning id)
insert into ids select 'photo', id from p;

select is((select count(*)::int from audit_log where subject_id = pg_temp.id('Kind')), 1, 'creating a person is logged once (system)');

set local role authenticated;
select set_config('request.jwt.claims', '{"sub": "00000000-0000-4000-8000-0000000000d1", "role": "authenticated", "sms": {"roles": {"test-audit": ["w"]}}}', true);

update persons set email = 'neu@example.invalid' where id = pg_temp.id('Kind');
select is((select changes -> 'email' from audit_entries('person', pg_temp.id('Kind')) where action = 'update'),
  '{"old": "alt@example.invalid", "new": "neu@example.invalid"}'::jsonb, 'an update logs old and new');
select is((select by_name from audit_entries('person', pg_temp.id('Kind')) where action = 'update'), 'Schreiber', 'with the editor''s name');
select is((select by_name from audit_entries('person', pg_temp.id('Kind')) where action = 'insert'), 'System', 'and System when nobody was logged in');

update persons set email = 'neu@example.invalid' where id = pg_temp.id('Kind');
select is((select count(*)::int from audit_entries('person', pg_temp.id('Kind'))), 2, 'an update that changes nothing logs nothing');

update persons set custom = '{"allergien": "enc:v1:00000000:bnVlc3Nl"}' where id = pg_temp.id('Kind');
select ok((select changes ? 'custom.allergien' from audit_entries('person', pg_temp.id('Kind')) where changes ? 'custom.allergien'),
  'a custom field is logged by its key');

insert into person_details (organization_id, person_id, section, data)
values (pg_temp.id('org'), pg_temp.id('Kind'), 'health', '{"krankheiten": "enc:v1:00000000:QXN0aG1h"}');
insert into person_details (organization_id, person_id, section, data)
values (pg_temp.id('org'), pg_temp.id('Kind'), 'bank', '{"iban": "enc:v1:00000000:REUwMA=="}');
update events set title = 'Sommerlager' where id = pg_temp.id('event');
update gallery_photos set caption = 'Gruppenbild' where id = pg_temp.id('photo');
select is((select count(*)::int from audit_entries('person', pg_temp.id('Kind')) where section = 'health'), 1, 'a health detail is logged as section health');
select is((select count(*)::int from audit_entries('person', pg_temp.id('Kind')) where section = 'bank'), 1, 'and a bank detail as section bank');
select is((select changes -> 'title' ->> 'new' from audit_entries('event', pg_temp.id('event')) where action = 'update'), 'Sommerlager', 'event changes are logged');
select is((select changes -> 'caption' ->> 'new' from audit_entries('photo', pg_temp.id('photo')) where action = 'update'), 'Gruppenbild', 'photo changes are logged');

-- health reader: general + health, not bank
select set_config('request.jwt.claims', '{"sub": "00000000-0000-4000-8000-0000000000d1", "role": "authenticated", "sms": {"roles": {"test-audit": ["hr"]}}}', true);
select is((select array_agg(distinct section order by section) from audit_entries('person', pg_temp.id('Kind'))), array['general', 'health'], 'health.read sees general and health, not bank');
select is((select count(*)::int from audit_entries('event', pg_temp.id('event'))), 0, 'and no event log without events.write');
-- bank reader
select set_config('request.jwt.claims', '{"sub": "00000000-0000-4000-8000-0000000000d1", "role": "authenticated", "sms": {"roles": {"test-audit": ["bk"]}}}', true);
select is((select array_agg(distinct section order by section) from audit_entries('person', pg_temp.id('Kind'))), array['bank', 'general'], 'bank.read sees general and bank, not health');
-- unrelated member
select set_config('request.jwt.claims', '{"sub": "00000000-0000-4000-8000-0000000000d2", "role": "authenticated"}', true);
select is((select count(*)::int from audit_entries('person', pg_temp.id('Kind'))), 0, 'an unrelated member sees nothing');
select is((select count(*)::int from audit_entries('photo', pg_temp.id('photo'))), 0, 'nor photo history');
select is((select count(*)::int from audit_log), 0, 'the table itself is closed to everybody');

reset role;
select set_config('request.jwt.claims', '', true);
select is((select count(*)::int from audit_entries('person', pg_temp.id('Kind'))), 0, 'no login, no history');
delete from persons where id = pg_temp.id('Kind');
select is((select count(*)::int from audit_log where subject_id = pg_temp.id('Kind')), 0, 'deleting a person deletes their log, cascaded rows included');

select * from finish();
rollback;
