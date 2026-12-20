-- Migration 0033: file overview with several buckets, attendance only for leaders, color palette, activity log.
-- Rolled back.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select plan(24);

select app.apply_config('{"slug": "test-round", "name": "Stamm R", "roles": [
  {"key": "admin", "name": "Administration", "permissions": ["all"]},
  {"key": "stafue", "name": "Stammesführung", "permissions": ["org.admin", "attendance.read", "events.write"]},
  {"key": "kasse", "name": "Kasse", "permissions": ["registrations.write"]}]}');
create temp table ids (name text primary key, id uuid not null);
grant select on ids to authenticated;
insert into ids select 'org', id from organizations where slug = 'test-round';
create function pg_temp.id(n text) returns uuid language sql stable as $$ select id from ids where name = n $$;
create function pg_temp.as_login(sub text, roles text default '[]') returns void language sql as $$
  select set_config('request.jwt.claims', format('{"sub": "%s", "role": "authenticated", "sms": {"roles": {"test-round": %s}}}', sub, roles), true) $$;

insert into accounts (id, name) values ('00000000-0000-4000-8000-0000000000a1', 'Eltern'), ('00000000-0000-4000-8000-0000000000a2', 'Leitung'),
  ('00000000-0000-4000-8000-0000000000a3', 'Stafü'), ('00000000-0000-4000-8000-0000000000a4', 'Admin');
with p as (insert into persons (organization_id, first_name, last_name, account_id) values (pg_temp.id('org'), 'Kind', 'R', null) returning id)
insert into ids select 'kid', id from p;
with p as (insert into persons (organization_id, first_name, last_name, account_id) values (pg_temp.id('org'), 'Eltern', 'R', '00000000-0000-4000-8000-0000000000a1') returning id)
insert into ids select 'parent', id from p;
with p as (insert into persons (organization_id, first_name, last_name, account_id) values (pg_temp.id('org'), 'Leiterin', 'R', '00000000-0000-4000-8000-0000000000a2') returning id)
insert into ids select 'leader', id from p;
with h as (insert into households (organization_id, name) values (pg_temp.id('org'), 'Familie R') returning id) insert into ids select 'household', id from h;
insert into household_members (organization_id, household_id, person_id, role) values
  (pg_temp.id('org'), pg_temp.id('household'), pg_temp.id('kid'), 'child'), (pg_temp.id('org'), pg_temp.id('household'), pg_temp.id('parent'), 'guardian');
with g as (insert into groups (organization_id, name) values (pg_temp.id('org'), 'Meute R') returning id) insert into ids select 'group', id from g;
insert into group_memberships (organization_id, group_id, person_id, function) values
  (pg_temp.id('org'), pg_temp.id('group'), pg_temp.id('kid'), 'member'), (pg_temp.id('org'), pg_temp.id('group'), pg_temp.id('leader'), 'leader');
with e as (insert into events (organization_id, title, starts_at) values (pg_temp.id('org'), 'Gruppenstunde R', now() - interval '1 day') returning id)
insert into ids select 'event', id from e;
insert into event_attendance (organization_id, event_id, person_id) values (pg_temp.id('org'), pg_temp.id('event'), pg_temp.id('kid'));

-- 1. attendance
set local role authenticated;
select pg_temp.as_login('00000000-0000-4000-8000-0000000000a1');
select ok(app.can_act_for(pg_temp.id('kid')), 'the parent acts for the child');
select is((select count(*)::int from event_attendance), 0, 'but does not see the attendance');
select pg_temp.as_login('00000000-0000-4000-8000-0000000000a2');
select is((select count(*)::int from event_attendance), 1, 'the leader of the child''s group sees it');
select pg_temp.as_login('00000000-0000-4000-8000-0000000000a3', '["stafue"]');
select is((select count(*)::int from event_attendance), 1, 'attendance.read (Stammesführung) sees it');
select pg_temp.as_login('00000000-0000-4000-8000-0000000000a3', '["kasse"]');
select is((select count(*)::int from event_attendance), 0, 'registrations.write alone (Kasse) reads no attendance');
select throws_ok(format($$insert into event_attendance (organization_id, event_id, person_id) values (%L, %L, %L)$$,
  pg_temp.id('org'), pg_temp.id('event'), pg_temp.id('leader')), '42501', null, 'and records none');
select ok('attendance.read' = any (app.permission_keys()) and 'log.read' = any (app.permission_keys()), 'the new permissions exist');

-- 2. events where Halstücher are awarded
reset role;
select is((select awards_enabled from events where id = pg_temp.id('event')), false, 'events award nothing by default');

-- 3. palette
set local role authenticated;
select pg_temp.as_login('00000000-0000-4000-8000-0000000000a1');
select throws_ok(format($$insert into organization_colors (organization_id, key, name, light) values (%L, 'wald', 'Wald', '#2E7D32')$$, pg_temp.id('org')),
  '42501', null, 'members add no colors');
select pg_temp.as_login('00000000-0000-4000-8000-0000000000a3', '["stafue"]');
select lives_ok(format($$insert into organization_colors (organization_id, key, name, light) values (%L, 'wald', 'Wald', '#2E7D32')$$, pg_temp.id('org')),
  'org.admin adds a color');
select throws_ok(format($$insert into organization_colors (organization_id, key, name, light) values (%L, 'kaputt', 'Kaputt', 'green')$$, pg_temp.id('org')),
  '23514', null, 'only hex values');
select pg_temp.as_login('00000000-0000-4000-8000-0000000000a1');
select is((select count(*)::int from organization_colors where key = 'wald'), 1, 'members read the palette');
reset role;
select app.apply_colors(pg_temp.id('org'), '[{"key": "wald", "name": "Waldgrün", "light": "#1B5E20", "dark": "#81C784"}]');
select is((select name || ' ' || dark from organization_colors where organization_id = pg_temp.id('org') and key = 'wald'), 'Waldgrün #81C784',
  'the configuration updates a color');

-- 4. activity log
set local role authenticated;
select pg_temp.as_login('00000000-0000-4000-8000-0000000000a3', '["stafue"]');
update events set title = 'Gruppenstunde R (neu)' where id = pg_temp.id('event');
reset role;
select is((select by::text || ' ' || via || ' ' || action || ' ' || (changes -> 'title' ->> 'new') from activity_log
           where organization_id = pg_temp.id('org') and area = 'events' and action = 'update'),
  '00000000-0000-4000-8000-0000000000a3 app update Gruppenstunde R (neu)', 'a change is logged with who, how and the new value');
select is((select label from activity_log where organization_id = pg_temp.id('org') and area = 'event_attendance' and action = 'insert'),
  'Kind R · Gruppenstunde R', 'rows of link tables get a readable label');
select ok(not exists (select 1 from activity_log where organization_id = pg_temp.id('org') and area = 'events' and changes ? 'updated_at'),
  'bookkeeping columns are left out');

-- sms-api acting for a login (claims.actor)
select set_config('request.jwt.claims', '{"role": "service_role", "actor": "00000000-0000-4000-8000-0000000000a4"}', true);
update persons set first_name = 'Kindchen' where id = pg_temp.id('kid');
select app.log_event(pg_temp.id('org'), '00000000-0000-4000-8000-0000000000a4', 'role.add', 'role_members', 'Leitung', '{"role": "Stammesführung"}');
select is((select by::text || ' ' || via from activity_log where organization_id = pg_temp.id('org') and area = 'persons' and action = 'update'),
  '00000000-0000-4000-8000-0000000000a4 server', 'changes by sms-api name the login it acted for');

set local role authenticated;
select pg_temp.as_login('00000000-0000-4000-8000-0000000000a1');
select is((select count(*)::int from activity_log), 0, 'nobody reads the table directly');
select throws_ok(format($$select * from activity_entries(%L)$$, pg_temp.id('org')), '42501', null, 'members get no log');
select pg_temp.as_login('00000000-0000-4000-8000-0000000000a3', '["stafue"]');
select throws_ok(format($$select * from activity_entries(%L)$$, pg_temp.id('org')), '42501', null, 'org.admin alone is not enough (log.read)');
select pg_temp.as_login('00000000-0000-4000-8000-0000000000a4', '["admin"]');
select ok((select count(*) from activity_entries(pg_temp.id('org'), areas => array['role_members'])) = 1, 'the administration reads the log, filtered by area');
select is((select by_name from activity_entries(pg_temp.id('org'), q => 'Kindchen', lim => 1)), 'Admin', 'searching finds values, with the name of who did it');
select lives_ok(format($$select log_sign_in(%L)$$, pg_temp.id('org')), 'a sign-in is logged');
select is((select count(*)::int from activity_entries(pg_temp.id('org'), actions => array['sign_in'])), 1, 'and listed');

select * from finish();
rollback;
