-- Event debits (#77): readable with fees.read only, never writable by a login (sms-api writes). Rolled back.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select plan(4);

select app.apply_config('{"slug": "test-debit", "name": "Stamm D",
  "roles": [{"key": "kasse", "name": "Kasse", "permissions": ["fees.read", "fees.write"]},
            {"key": "mv", "name": "MV", "permissions": ["persons.read"]}],
  "calendars": [{"key": "fahrten", "name": "Fahrten"}]}');
create temp table ids (name text primary key, id uuid not null);
grant select on ids to authenticated;
insert into ids select 'org', id from organizations where slug = 'test-debit';
create function pg_temp.id(n text) returns uuid language sql stable as $$ select id from ids where name = n $$;
insert into accounts (id) values ('00000000-0000-4000-8000-0000000000d1'), ('00000000-0000-4000-8000-0000000000d2');
insert into persons (organization_id, first_name, last_name, account_id) values
  (pg_temp.id('org'), 'Kai', 'Kasse', '00000000-0000-4000-8000-0000000000d1'),
  (pg_temp.id('org'), 'Mia', 'Verwaltung', '00000000-0000-4000-8000-0000000000d2');
with e as (insert into events (organization_id, calendar_id, title, starts_at)
  select pg_temp.id('org'), id, 'Lager', now() + interval '30 days' from calendars where organization_id = pg_temp.id('org') returning id)
insert into ids select 'event', id from e;
insert into event_debits (organization_id, event_id, collection_date, reference, person_ids, amounts, total)
  values (pg_temp.id('org'), pg_temp.id('event'), current_date + 5, 'Lager', array[gen_random_uuid()], array[25.00], 25.00);

set local role authenticated;
select set_config('request.jwt.claims', '{"sub": "00000000-0000-4000-8000-0000000000d1", "role": "authenticated", "sms": {"roles": {"test-debit": ["kasse"]}}}', true);
select is((select count(*)::int from event_debits), 1, 'the treasurer reads event debits');
select throws_ok(format($$insert into event_debits (organization_id, event_id, collection_date, reference, person_ids, amounts, total)
  values (%L, %L, current_date, 'x', array[gen_random_uuid()], array[1.00], 1.00)$$, pg_temp.id('org'), pg_temp.id('event')),
  '42501', null, 'but can''t write them');
select set_config('request.jwt.claims', '{"sub": "00000000-0000-4000-8000-0000000000d2", "role": "authenticated", "sms": {"roles": {"test-debit": ["mv"]}}}', true);
select is((select count(*)::int from event_debits), 0, 'without fees.read nothing is visible');
reset role;
select is((select count(*)::int from event_debits), 1, 'the row is there');

select * from finish();
rollback;
