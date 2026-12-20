-- Fundsachen: owners report themselves (#164). Reports are seen by the reporting person and fundsachen.write only;
-- everybody else only sees the flag owner_reported. Rolled back.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select plan(11);

select app.apply_config('{"slug": "test-claim", "name": "Stamm C",
  "roles": [{"key": "leitung", "name": "Leitung", "permissions": ["fundsachen.write"]}]}');
create temp table ids (name text primary key, id uuid not null);
grant select on ids to authenticated;
insert into ids select 'org', id from organizations where slug = 'test-claim';
create function pg_temp.id(n text) returns uuid language sql stable as $$ select id from ids where name = n $$;
insert into accounts (id) values ('00000000-0000-4000-8000-0000000000c1'), ('00000000-0000-4000-8000-0000000000c2'),
  ('00000000-0000-4000-8000-0000000000c3');
insert into persons (organization_id, first_name, last_name, account_id) values
  (pg_temp.id('org'), 'Mia', 'Melder', '00000000-0000-4000-8000-0000000000c1'),
  (pg_temp.id('org'), 'Otto', 'Anderer', '00000000-0000-4000-8000-0000000000c2');
with f as (insert into fundsachen (organization_id, title) values (pg_temp.id('org'), 'Regenjacke') returning id)
insert into ids select 'item', id from f;

set local role authenticated;
select set_config('request.jwt.claims', '{"sub": "00000000-0000-4000-8000-0000000000c1", "role": "authenticated", "sms": {"roles": {}}}', true);
select lives_ok(format($$insert into fundsache_claims (organization_id, fundsache_id) values (%L, %L)$$, pg_temp.id('org'), pg_temp.id('item')), 'a member reports');
select is((select name from fundsache_claims), 'Mia Melder', 'with the name from the member data');
select throws_ok(format($$insert into fundsache_claims (organization_id, fundsache_id) values (%L, %L)$$, pg_temp.id('org'), pg_temp.id('item')), '23505', null, 'only once');
select is((select owner_reported from fundsachen where id = pg_temp.id('item')), true, 'the item is marked: owner reported');

-- somebody else: sees the mark, not the report
select set_config('request.jwt.claims', '{"sub": "00000000-0000-4000-8000-0000000000c2", "role": "authenticated", "sms": {"roles": {}}}', true);
select is((select owner_reported from fundsachen where id = pg_temp.id('item')), true, 'others see the mark');
select is((select count(*)::int from fundsache_claims), 0, 'but not who reported');
select lives_ok($$delete from fundsache_claims$$, 'others can''t withdraw it (no row visible)');

-- the leadership sees the report (and the name)
select set_config('request.jwt.claims', '{"sub": "00000000-0000-4000-8000-0000000000c3", "role": "authenticated", "sms": {"roles": {"test-claim": ["leitung"]}}}', true);
select results_eq('select name from fundsache_claims', array['Mia Melder'], 'fundsachen.write sees who reported');

-- the reporter withdraws: the mark goes
select set_config('request.jwt.claims', '{"sub": "00000000-0000-4000-8000-0000000000c1", "role": "authenticated", "sms": {"roles": {}}}', true);
delete from fundsache_claims;
select is((select count(*)::int from fundsache_claims), 0, 'the reporter withdraws');
reset role;
select is((select owner_reported from fundsachen where id = pg_temp.id('item')), false, 'and the mark is gone');
set local role authenticated;
select set_config('request.jwt.claims', '{"sub": "00000000-0000-4000-8000-0000000000c9", "role": "authenticated", "sms": {"roles": {}}}', true);
select throws_ok(format($$insert into fundsache_claims (organization_id, fundsache_id) values (%L, %L)$$, pg_temp.id('org'), pg_temp.id('item')), '42501', null, 'non-members can''t report');
reset role;

select * from finish();
rollback;
