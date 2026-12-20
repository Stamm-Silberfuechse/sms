-- Vorfälle (#285): only sealed text, written only by sms-api (no writing for logins), read only by the direct leaders of the
-- event's groups, and part of the Fahrtenmappe.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select plan(9);

select app.apply_config('{"slug": "test-inc", "name": "Stamm I", "short_name": "I",
  "roles": [{"key": "admin", "name": "Admin", "permissions": ["all"]}]}');
create temp table ids (name text primary key, id uuid not null);
grant select on ids to authenticated;
insert into ids select 'org', id from organizations where slug = 'test-inc';
create function pg_temp.id(n text) returns uuid language sql stable as $$ select id from ids where name = n $$;
grant execute on function pg_temp.id(text) to authenticated;
insert into accounts (id) values ('00000000-0000-4000-8000-0000000000a1'), ('00000000-0000-4000-8000-0000000000a2');

with g as (insert into groups (organization_id, name) values (pg_temp.id('org'), 'Trupp') returning id) insert into ids select 'trupp', id from g;
with p as (insert into persons (organization_id, first_name, last_name, account_id) values
  (pg_temp.id('org'), 'Lea', 'Leitung', '00000000-0000-4000-8000-0000000000a1') returning id) insert into ids select 'lea', id from p;
with p as (insert into persons (organization_id, first_name, last_name) values (pg_temp.id('org'), 'Kim', 'Kind') returning id)
  insert into ids select 'kim', id from p;
insert into group_memberships (organization_id, group_id, person_id, function) values
  (pg_temp.id('org'), pg_temp.id('trupp'), pg_temp.id('lea'), 'leader'), (pg_temp.id('org'), pg_temp.id('trupp'), pg_temp.id('kim'), 'member');
with e as (insert into events (organization_id, title, starts_at) values (pg_temp.id('org'), 'Lager', now() + interval '2 hours') returning id)
  insert into ids select 'lager', id from e;
insert into event_groups (organization_id, event_id, group_id) values (pg_temp.id('org'), pg_temp.id('lager'), pg_temp.id('trupp'));

select throws_ok($$insert into event_incidents (id, organization_id, event_id, occurred_at, note)
  values (gen_random_uuid(), pg_temp.id('org'), pg_temp.id('lager'), now(), 'Knie aufgeschürft')$$, '23514', null, 'only sealed text');
insert into event_incidents (id, organization_id, event_id, person_id, person_name, occurred_at, note, created_by)
  values ('00000000-0000-4000-8000-00000000c001', pg_temp.id('org'), pg_temp.id('lager'), pg_temp.id('kim'), 'Kim Kind', now(), 'enc:v1:0000abcd:S25pZQ==',
    '00000000-0000-4000-8000-0000000000a1');

set local role authenticated;
select set_config('request.jwt.claims', '{"sub": "00000000-0000-4000-8000-0000000000a1", "role": "authenticated"}', true);
select is((select count(*)::int from event_incidents), 1, 'the direct leader reads them');
select throws_ok($$insert into event_incidents (id, organization_id, event_id, occurred_at, note, created_by)
  values (gen_random_uuid(), pg_temp.id('org'), pg_temp.id('lager'), now(), 'enc:v1:0000abcd:QQ==', auth.uid())$$, '42501', null,
  'logins do not write them (sms-api does, sealed)');
select throws_ok($$update event_incidents set person_name = 'x'$$, '42501', null, 'nor change them');
select throws_ok($$delete from event_incidents$$, '42501', null, 'nor delete them');
select is((select d -> 'incidents' -> 0 ->> 'note' from (select app.offline_bundle(pg_temp.id('lager'), 'x') as d) b),
  'enc:v1:0000abcd:S25pZQ==', 'the Fahrtenmappe brings them, sealed');

select set_config('request.jwt.claims', '{"sub": "00000000-0000-4000-8000-0000000000a2", "role": "authenticated", "sms": {"roles": {"test-inc": ["admin"]}}}', true);
select is((select count(*)::int from event_incidents), 0, 'a role with every right but no group does not');
reset role;
delete from group_memberships where person_id = pg_temp.id('lea');
set local role authenticated;
select set_config('request.jwt.claims', '{"sub": "00000000-0000-4000-8000-0000000000a1", "role": "authenticated"}', true);
select is((select count(*)::int from event_incidents), 0, 'no longer leading: no longer reading');
reset role;
delete from events where id = pg_temp.id('lager');
select is((select count(*)::int from event_incidents where organization_id = pg_temp.id('org')), 0, 'gone with the event');

select * from finish();
rollback;
