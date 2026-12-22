-- Migration 0096 (#10): Löschfristen für alle Datenarten. Rolled back.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select set_config('sms.via_api', 'on', true);  -- writes of encrypted columns as sms-api does them (#12)
select plan(16);

select app.apply_config('{"slug": "test-frist", "name": "Stamm F", "roles": [{"key": "admin", "name": "Admin", "permissions": ["org.admin"]}]}');
create temp table ids (name text primary key, id uuid not null);
grant select on ids to authenticated;
insert into ids select 'org', id from organizations where slug = 'test-frist';
create function pg_temp.id(n text) returns uuid language sql stable as $$ select id from ids where name = n $$;
create function pg_temp.sealed(t text) returns text language sql immutable as $$ select 'enc:v1:0000abcd:' || encode(convert_to(t, 'UTF8'), 'base64') $$;

-- 1. "Ehemalig" only with an end date
select throws_ok(format($$insert into persons (organization_id, first_name, last_name, status) values (%L, 'Ohne', 'Datum', 'former')$$, pg_temp.id('org')),
  '23514', null, 'a former member without an end date cannot be stored');
with p as (insert into persons (organization_id, first_name, last_name, status) values (pg_temp.id('org'), 'Aktiv', 'F', 'active') returning id)
insert into ids select 'active', id from p;
select throws_ok(format($$update persons set status = 'former' where id = %L$$, pg_temp.id('active')), '23514', null, 'nor can a member become one without it');
select lives_ok(format($$update persons set status = 'former', member_until = current_date where id = %L$$, pg_temp.id('active')),
  'with the date it works');

-- the data: a member who left four years ago, with a document, a fee entry of last year; old events with registrations
with p as (insert into persons (organization_id, first_name, last_name, status, member_until) values
  (pg_temp.id('org'), 'Lange', 'Weg', 'former', current_date - 4 * 365) returning id) insert into ids select 'gone', id from p;
with t as (insert into file_tags (organization_id, name, position, retention_months) values (pg_temp.id('org'), 'Einverständnis', 1, 12) returning id)
insert into ids select 'tag', id from t;
with f as (insert into person_files (organization_id, person_id, tag_id, name, storage_path)
  values (pg_temp.id('org'), pg_temp.id('gone'), pg_temp.id('tag'), 'Erklärung.pdf', 'x/y/z') returning id) insert into ids select 'file', id from f;
insert into fee_years (organization_id, year, amount) values
  (pg_temp.id('org'), extract(year from current_date)::integer - 1, 40), (pg_temp.id('org'), extract(year from current_date)::integer - 12, 30);
with f as (insert into fee_entries (organization_id, year, person_id, months) values
  (pg_temp.id('org'), extract(year from current_date)::integer - 1, pg_temp.id('gone'), 12) returning id) insert into ids select 'fee', id from f;
with f as (insert into fee_entries (organization_id, year, person_id, months) values
  (pg_temp.id('org'), extract(year from current_date)::integer - 12, pg_temp.id('active'), 12) returning id) insert into ids select 'old-fee', id from f;
with r as (insert into sepa_runs (organization_id, collection_date, reference, seq_type, schema, count, total, xml)
  values (pg_temp.id('org'), current_date - 12 * 365, 'Beitrag alt', 'RCUR', 'p', 1, 1, pg_temp.sealed('<Document/>')) returning id)
insert into ids select 'sepa', id from r;
with e as (insert into events (organization_id, title, starts_at) values (pg_temp.id('org'), 'Lager vor zwei Jahren', now() - interval '2 years'),
  (pg_temp.id('org'), 'Lager vor vier Jahren', now() - interval '4 years') returning title, id)
insert into ids select title, id from e;
with s as (insert into registration_submissions (organization_id, event_id, contact_name, contact_email, contact_phone)
  values (pg_temp.id('org'), pg_temp.id('Lager vor zwei Jahren'), 'Mutter F', 'mutter@example.invalid', '0123') returning id) insert into ids select 'sub2', id from s;
with s as (insert into registration_submissions (organization_id, event_id, contact_name, contact_email)
  values (pg_temp.id('org'), pg_temp.id('Lager vor vier Jahren'), 'Vater F', 'vater@example.invalid') returning id) insert into ids select 'sub4', id from s;
with r as (insert into event_registrations (organization_id, event_id, submission_id, first_name, last_name, birthday)
  values (pg_temp.id('org'), pg_temp.id('Lager vor zwei Jahren'), pg_temp.id('sub2'), 'Gast', 'Kind', '2014-05-05') returning id) insert into ids select 'guest', id from r;
insert into registration_signatures (organization_id, submission_id, image, signed_name, consent_version) values
  (pg_temp.id('org'), pg_temp.id('sub2'), pg_temp.sealed('png'), 'Mutter F', '1'), (pg_temp.id('org'), pg_temp.id('sub4'), pg_temp.sealed('png'), 'Vater F', '1');

-- 2. every kind appears in the overview, the due ones with their items
set local role authenticated;
select set_config('request.jwt.claims', '{"sub": "00000000-0000-4000-8000-0000000000f1", "role": "authenticated", "sms": {"roles": {"test-frist": ["admin"]}}}', true);
select results_eq(format('select kind, count from retention_overview(%L) order by kind', pg_temp.id('org')),
  $$values ('former_bank', 0), ('former_clearance', 0), ('former_document', 1), ('former_health', 0), ('former_person', 1), ('old_fees', 1),
          ('old_sepa', 1), ('registration_contact', 2), ('registration_guest', 1), ('registration_health', 0), ('registration_signature', 1)$$,
  'every kind is listed; due: the document, the person, the old fee and SEPA run, both contacts, the guest, the signature of four years ago');
select is((select items -> 0 ->> 'label' from retention_overview(pg_temp.id('org')) where kind = 'registration_signature'), 'Vater F · Lager vor vier Jahren',
  'the signature after 36 months, not the one of two years ago');

-- 3. deleting
select is(apply_retention(pg_temp.id('org')) ->> 'former_person', '1', 'deleting reports the person');
reset role;
select is((select count(*)::int from persons where id = pg_temp.id('gone')), 0, 'the former member is gone');
select is((select person_id from fee_entries where id = pg_temp.id('fee')), null, 'the fee entry of last year stays, without the person');
select is((select count(*)::int from fee_entries where id = pg_temp.id('old-fee')), 0, 'the fee entry of twelve years ago is gone');
select is((select count(*)::int from sepa_runs where id = pg_temp.id('sepa')), 0, 'so is the old SEPA file');
select is((select count(*)::int from person_files where id = pg_temp.id('file')), 0, 'and the document');
select is((select contact_name || contact_email || contact_phone from registration_submissions where id = pg_temp.id('sub2')), '',
  'the contact data of the old registration are emptied');
select is((select first_name || '|' || last_name || '|' || coalesce(birthday::text, '') from event_registrations where id = pg_temp.id('guest')),
  '(gelöscht)||', 'the guest''s name and birthday are gone, the registration stays for the numbers');
select is((select count(*)::int from registration_signatures where organization_id = pg_temp.id('org')), 1, 'one signature is left (the younger one)');
select is((select count(*)::int from app.retention_candidates(pg_temp.id('org'))), 0, 'nothing is due any more');
select is((select changes ->> 'registration_contact' from activity_log where action = 'privacy.retention' and organization_id = pg_temp.id('org')),
  '2', 'one entry in the activity log names the counts');

select * from finish();
rollback;
