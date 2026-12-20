-- Migration 0034: the mail server is out of reach of the app, fees and SEPA runs for fees.read/fees.write,
-- member lists (own, shared: a list is its columns). Rolled back.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select plan(20);

select app.apply_config('{"slug": "test-fin", "name": "Stamm F", "roles": [
  {"key": "kasse", "name": "Kasse", "permissions": ["persons.read", "bank.write", "fees.write", "lists.write"]},
  {"key": "stafue", "name": "Stammesführung", "permissions": ["org.admin", "fees.read", "lists.write"]}]}');
create temp table ids (name text primary key, id uuid not null);
grant select on ids to authenticated;
insert into ids select 'org', id from organizations where slug = 'test-fin';
create function pg_temp.id(n text) returns uuid language sql stable as $$ select id from ids where name = n $$;
create function pg_temp.as_login(sub text, roles text default '[]') returns void language sql as $$
  select set_config('request.jwt.claims', format('{"sub": "%s", "role": "authenticated", "sms": {"roles": {"test-fin": %s}}}', sub, roles), true) $$;

insert into accounts (id, name) values ('00000000-0000-4000-8000-0000000000b1', 'Kasse'), ('00000000-0000-4000-8000-0000000000b2', 'Stafü'),
  ('00000000-0000-4000-8000-0000000000b3', 'Leiterin'), ('00000000-0000-4000-8000-0000000000b4', 'Eltern');
with p as (insert into persons (organization_id, first_name, last_name) values (pg_temp.id('org'), 'Kind', 'F') returning id) insert into ids select 'kid', id from p;
with p as (insert into persons (organization_id, first_name, last_name, account_id) values (pg_temp.id('org'), 'Leiterin', 'F', '00000000-0000-4000-8000-0000000000b3') returning id)
insert into ids select 'leader', id from p;
with p as (insert into persons (organization_id, first_name, last_name, account_id) values (pg_temp.id('org'), 'Eltern', 'F', '00000000-0000-4000-8000-0000000000b4') returning id)
insert into ids select 'parent', id from p;
with g as (insert into groups (organization_id, name) values (pg_temp.id('org'), 'Sippe F') returning id) insert into ids select 'group', id from g;
insert into group_memberships (organization_id, group_id, person_id, function) values
  (pg_temp.id('org'), pg_temp.id('group'), pg_temp.id('kid'), 'member'), (pg_temp.id('org'), pg_temp.id('group'), pg_temp.id('leader'), 'leader');
insert into mail_settings (organization_id, host, password_enc) values (pg_temp.id('org'), 'smtp.example.org', 'v1:secret');

set local role authenticated;
-- 1. mail server
select pg_temp.as_login('00000000-0000-4000-8000-0000000000b2', '["stafue"]');
select is((select count(*)::int from mail_settings), 0, 'not even org.admin reads the mail server table (only sms-api)');
select throws_ok(format($$insert into mail_settings (organization_id, host) values (%L, 'x')$$, pg_temp.id('org')), '42501', null, 'nor writes it');

-- 2. fees
select pg_temp.as_login('00000000-0000-4000-8000-0000000000b1', '["kasse"]');
select lives_ok(format($$insert into fee_years (organization_id, year, amount, reference) values (%L, 2026, 40, 'Beitrag 2026')$$, pg_temp.id('org')),
  'the Kassenwart creates a fee year');
select lives_ok(format($$insert into fee_entries (organization_id, year, person_id, months) values (%L, 2026, %L, 9)$$, pg_temp.id('org'), pg_temp.id('kid')),
  'and enters months for a member');
select throws_ok(format($$insert into fee_entries (organization_id, year, person_id, months) values (%L, 2026, %L, 13)$$, pg_temp.id('org'), pg_temp.id('leader')),
  '23514', null, 'at most 12 months');
select lives_ok(format($$insert into fee_settings (organization_id, creditor_name, creditor_iban) values (%L, 'Stamm F', 'DE89370400440532013000')$$, pg_temp.id('org')),
  'and keeps the creditor data');
select throws_ok(format($$insert into sepa_runs (organization_id, collection_date, reference, seq_type, schema, count, total, xml) values (%L, current_date, 'x', 'RCUR', 'pain.008.001.08', 1, 1, '<x/>')$$, pg_temp.id('org')),
  '42501', null, 'SEPA runs are written by sms-api only');
select pg_temp.as_login('00000000-0000-4000-8000-0000000000b2', '["stafue"]');
select is((select count(*)::int from fee_entries), 1, 'fees.read (Stammesführung) reads the fees');
update fee_entries set months = 12;
select is((select months::int from fee_entries), 9, 'but changes nothing');
select pg_temp.as_login('00000000-0000-4000-8000-0000000000b4');
select is((select count(*)::int from fee_entries) + (select count(*)::int from fee_years) + (select count(*)::int from fee_settings), 0, 'members see no fees');

-- 3. lists
select pg_temp.as_login('00000000-0000-4000-8000-0000000000b3');
select ok(app.can_use_lists(pg_temp.id('org')), 'a group leader may use lists without a role');
select lives_ok(format($$insert into member_lists (organization_id, name, columns) values (%L, 'Meine Sippe', '["first_name"]')$$, pg_temp.id('org')),
  'and saves an own list');
select throws_ok(format($$insert into member_lists (organization_id, kind, name) values (%L, 'template', 'Vorlage')$$, pg_temp.id('org')),
  '42703', null, 'lists have no kind, source or filters any more: only columns');
select pg_temp.as_login('00000000-0000-4000-8000-0000000000b1', '["kasse"]');
select is((select count(*)::int from member_lists), 0, 'someone else''s list stays private');
select pg_temp.as_login('00000000-0000-4000-8000-0000000000b3');
update member_lists set shared = true;
select pg_temp.as_login('00000000-0000-4000-8000-0000000000b1', '["kasse"]');
select is((select count(*)::int from member_lists), 1, 'shared, others with lists see it');
update member_lists set name = 'Übernommen';
select is((select name from member_lists), 'Meine Sippe', 'but cannot change it');
select pg_temp.as_login('00000000-0000-4000-8000-0000000000b4');
select is((select count(*)::int from member_lists), 0, 'parents see no lists');
select ok(not app.can_use_lists(pg_temp.id('org')), 'and may not use them');
select pg_temp.as_login('00000000-0000-4000-8000-0000000000b2', '["stafue"]');
select throws_ok($$select app.apply_config('{"slug": "test-fin", "name": "x", "roles": [{"key": "r", "name": "R", "permissions": ["lists.templates"]}]}')$$,
  null, null, 'the permission lists.templates does not exist any more');
delete from member_lists where name = 'Meine Sippe';
select is((select count(*)::int from member_lists), 0, 'org.admin may remove anyone''s list');

select * from finish();
rollback;
