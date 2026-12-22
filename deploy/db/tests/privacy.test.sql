-- Migration 0035: sensitive values only encrypted, logs without them, deleting forgets, retention, data export.
-- Rolled back.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select set_config('sms.via_api', 'on', true);  -- writes of encrypted columns as sms-api does them (#12)
select plan(24);

select app.apply_config('{"slug": "test-dsgvo", "name": "Stamm D", "roles": [
  {"key": "admin", "name": "Admin", "permissions": ["org.admin"]},
  {"key": "kasse", "name": "Kasse", "permissions": ["persons.read", "bank.write", "fees.write"]}]}');
create temp table ids (name text primary key, id uuid not null);
grant select on ids to authenticated;
insert into ids select 'org', id from organizations where slug = 'test-dsgvo';
create function pg_temp.id(n text) returns uuid language sql stable as $$ select id from ids where name = n $$;
create function pg_temp.as_login(sub text, roles text default '[]') returns void language sql as $$
  select set_config('request.jwt.claims', format('{"sub": "%s", "role": "authenticated", "sms": {"roles": {"test-dsgvo": %s}}}', sub, roles), true) $$;
create function pg_temp.sealed(t text) returns text language sql immutable as $$ select 'enc:v1:0000abcd:' || encode(convert_to(t, 'UTF8'), 'base64') $$;

insert into accounts (id, name) values ('00000000-0000-4000-8000-0000000000d1', 'Admin'), ('00000000-0000-4000-8000-0000000000d2', 'Mutter'),
  ('00000000-0000-4000-8000-0000000000d3', 'Fremd');
with p as (insert into persons (organization_id, first_name, last_name, birthday) values (pg_temp.id('org'), 'Kind', 'D', '2015-01-01') returning id)
insert into ids select 'kid', id from p;
with p as (insert into persons (organization_id, first_name, last_name, account_id) values (pg_temp.id('org'), 'Mutter', 'D', '00000000-0000-4000-8000-0000000000d2') returning id)
insert into ids select 'mother', id from p;
with h as (insert into households (organization_id, name) values (pg_temp.id('org'), 'Familie D') returning id) insert into ids select 'household', id from h;
insert into household_members (organization_id, household_id, person_id, role) values
  (pg_temp.id('org'), pg_temp.id('household'), pg_temp.id('mother'), 'guardian'), (pg_temp.id('org'), pg_temp.id('household'), pg_temp.id('kid'), 'child');
with p as (insert into persons (organization_id, first_name, last_name, status, member_until) values
  (pg_temp.id('org'), 'Ehemalig', 'D', 'former', current_date - 400) returning id) insert into ids select 'former', id from p;
with e as (insert into events (organization_id, title, starts_at) values (pg_temp.id('org'), 'Altes Lager', now() - interval '1 year') returning id)
insert into ids select 'old-event', id from e;
with s as (insert into registration_submissions (organization_id, event_id, contact_name, contact_email)
  values (pg_temp.id('org'), pg_temp.id('old-event'), 'Mutter D', 'mutter@example.invalid') returning id) insert into ids select 'sub', id from s;

-- 1. only encrypted values
select is(app.is_sealed(pg_temp.sealed('Nüsse')), true, 'an encrypted value passes');
select is(app.is_sealed('Nüsse'), false, 'clear text does not');
select throws_ok(format($$insert into person_details (organization_id, person_id, section, data) values (%L, %L, 'health', '{"allergies": "Nüsse"}')$$,
  pg_temp.id('org'), pg_temp.id('kid')), '23514', null, 'clear-text health data is refused, whoever writes it');
select throws_ok(format($$insert into person_details (organization_id, person_id, section, data) values (%L, %L, 'bank', '{"iban": %s}')$$,
  pg_temp.id('org'), pg_temp.id('kid'), to_jsonb(pg_temp.sealed('x'))::text || ', "bic": true'), '23514', null, 'so is a single clear value next to encrypted ones');
select lives_ok(format($$insert into person_details (organization_id, person_id, section, data) values (%L, %L, 'health', %L)$$,
  pg_temp.id('org'), pg_temp.id('kid'), jsonb_build_object('allergies', pg_temp.sealed('Nüsse'))), 'encrypted health data is stored');
select throws_ok(format($$insert into event_registrations (organization_id, event_id, submission_id, first_name, last_name, diet) values (%L, %L, %L, 'A', 'B', 'vegan')$$,
  pg_temp.id('org'), pg_temp.id('old-event'), pg_temp.id('sub')), '23514', null, 'a registration''s diet only encrypted');
select throws_ok(format($$insert into event_registrations (organization_id, event_id, submission_id, first_name, last_name, answers) values (%L, %L, %L, 'A', 'B', '{"tshirt": "M"}')$$,
  pg_temp.id('org'), pg_temp.id('old-event'), pg_temp.id('sub')), '23514', null, 'and its answers too');
with r as (insert into event_registrations (organization_id, event_id, submission_id, first_name, last_name, diet, allergies, answers)
  values (pg_temp.id('org'), pg_temp.id('old-event'), pg_temp.id('sub'), 'Kind', 'D', pg_temp.sealed('vegan'), '', jsonb_build_object('tshirt', pg_temp.sealed('M')))
  returning id) insert into ids select 'reg', id from r;
select throws_ok(format($$insert into sepa_runs (organization_id, collection_date, reference, seq_type, schema, count, total, xml) values (%L, current_date, 'x', 'RCUR', 'p', 1, 1, '<Document/>')$$,
  pg_temp.id('org')), '23514', null, 'a SEPA file only encrypted');

-- 2. no values in the logs
select is((select changes -> 'data.allergies' from audit_log where subject_id = pg_temp.id('kid') and source = 'person_details'),
  '{"sealed": true, "action": "set"}'::jsonb, 'the change history records that a health field was set, not its value');
select is((select changes -> 'data' from activity_log where area = 'person_details' and refs ->> 'person_id' = pg_temp.id('kid')::text),
  '{"sealed": true, "action": "set", "fields": ["allergies"]}'::jsonb, 'the activity log names the field, not the value');
update person_details set data = jsonb_build_object('allergies', pg_temp.sealed('Nüsse, Milch')) where person_id = pg_temp.id('kid');
select is((select changes -> 'data' ->> 'action' from activity_log where area = 'person_details' and action = 'update'
           and refs ->> 'person_id' = pg_temp.id('kid')::text), 'changed', 'a change is "changed"');
select is((select changes -> 'diet' from activity_log where area = 'event_registrations' and row_id = pg_temp.id('reg')::text),
  '{"sealed": true, "action": "set"}'::jsonb, 'a registration''s diet neither');
select ok(not exists (select 1 from activity_log where organization_id = pg_temp.id('org') and changes::text like '%enc:v1:%')
          and not exists (select 1 from audit_log where organization_id = pg_temp.id('org') and changes::text like '%enc:v1:%'),
  'no encrypted value ends up in a log either');

-- 3. deleting a person: who did what stays, the values go
update persons set nickname = 'Kiki' where id = pg_temp.id('kid');
with p as (insert into persons (organization_id, first_name, last_name, phone) values (pg_temp.id('org'), 'Weg', 'D', '0123') returning id)
insert into ids select 'gone', id from p;
delete from persons where id = pg_temp.id('gone');
select is((select count(*)::int from activity_log where area = 'persons' and row_id = pg_temp.id('gone')::text), 2, 'creating and deleting stay in the log');
select is((select count(*)::int from activity_log where area = 'persons' and row_id = pg_temp.id('gone')::text and changes <> '{}'), 0,
  'without the deleted person''s data');

-- 4. retention
insert into person_details (organization_id, person_id, section, data) values
  (pg_temp.id('org'), pg_temp.id('former'), 'health', jsonb_build_object('allergies', pg_temp.sealed('Heu'))),
  (pg_temp.id('org'), pg_temp.id('former'), 'bank', jsonb_build_object('iban', pg_temp.sealed('DE89')));
insert into emergency_contacts (organization_id, person_id, name) values (pg_temp.id('org'), pg_temp.id('former'), 'Oma');
insert into fee_years (organization_id, year, amount) values (pg_temp.id('org'), 2099, 40);
insert into fee_entries (organization_id, year, person_id, months, collected_at) values (pg_temp.id('org'), 2099, pg_temp.id('former'), 12, now() - interval '2 months');

set local role authenticated;
select pg_temp.as_login('00000000-0000-4000-8000-0000000000d2');
select throws_ok(format('select * from retention_overview(%L)', pg_temp.id('org')), '42501', null, 'only the administration sees what is due');
select throws_ok(format('select apply_retention(%L)', pg_temp.id('org')), '42501', null, 'and deletes it');
select pg_temp.as_login('00000000-0000-4000-8000-0000000000d1', '["admin"]');
select results_eq(format('select kind, count from retention_overview(%L) order by kind', pg_temp.id('org')),
  $$values ('former_bank', 0), ('former_clearance', 0), ('former_document', 0), ('former_health', 1), ('former_person', 0), ('old_fees', 0),
          ('old_sepa', 0), ('registration_contact', 0), ('registration_guest', 0), ('registration_health', 1), ('registration_signature', 0)$$,
  'due: health of the former member (left 13 months ago), the old registration; bank not (debited 2 months ago)');
select is(apply_retention(pg_temp.id('org'), array['former_health', 'registration_health']),
  '{"former_bank": 0, "former_clearance": 0, "former_document": 0, "former_health": 1, "former_person": 0, "old_fees": 0, "old_sepa": 0, "registration_contact": 0, "registration_guest": 0, "registration_health": 1, "registration_signature": 0}'::jsonb, 'deleting reports what went');
reset role;
select is((select count(*)::int from person_details where person_id = pg_temp.id('former')) + (select count(*)::int from emergency_contacts where person_id = pg_temp.id('former')),
  1, 'health data and emergency contacts are gone, the bank data stays');
select is((select diet || allergies || answers::text from event_registrations where id = pg_temp.id('reg')), '{}', 'the registration keeps no diet, allergies, answers');
select is((select changes from activity_log where action = 'privacy.retention' and organization_id = pg_temp.id('org')),
  '{"former_bank": 0, "former_clearance": 0, "former_document": 0, "former_health": 1, "former_person": 0, "old_fees": 0, "old_sepa": 0, "registration_contact": 0, "registration_guest": 0, "registration_health": 1, "registration_signature": 0}'::jsonb, 'one entry in the activity log instead of one per row');

-- 5. data export: the family and the administration, nobody else
set local role authenticated;
select pg_temp.as_login('00000000-0000-4000-8000-0000000000d2');
select is((select person_export(pg_temp.id('kid')) -> 'details' -> 0 ->> 'section'), 'health', 'the mother gets her child''s data with the health section');
select pg_temp.as_login('00000000-0000-4000-8000-0000000000d3');
select is(person_export(pg_temp.id('kid')), null, 'a stranger gets nothing');

select * from finish();
rollback;
