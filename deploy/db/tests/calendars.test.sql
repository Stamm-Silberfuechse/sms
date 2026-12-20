-- Calendars are assigned to groups; a calendar can be restricted to them. Rolled back.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select plan(10);

select app.apply_config('{"slug": "test-cal", "name": "Stamm K",
  "roles": [{"key": "ev", "name": "Termine", "permissions": ["events.write"]}],
  "calendars": [{"key": "fahrten", "name": "Fahrten"}, {"key": "intern", "name": "Intern", "visibility": "groups"}],
  "groups": [{"name": "Stamm K", "children": [{"name": "Meute"}, {"name": "Führungsrunde", "calendar": "intern", "children": [{"name": "Küche"}]}]}]}');
create temp table ids (name text primary key, id uuid not null);
grant select on ids to authenticated;
insert into ids select 'org', id from organizations where slug = 'test-cal';
create function pg_temp.id(n text) returns uuid language sql stable as $$ select id from ids where name = n $$;
insert into ids select name, id from groups where organization_id = pg_temp.id('org');
insert into ids select key, id from calendars where organization_id = pg_temp.id('org');
insert into accounts (id, name) values ('00000000-0000-4000-8000-0000000000c1', 'Leiter'), ('00000000-0000-4000-8000-0000000000c2', 'Mama'),
  ('00000000-0000-4000-8000-0000000000c3', 'Fremd'), ('00000000-0000-4000-8000-0000000000c4', 'Koch');
with p as (insert into persons (organization_id, first_name, last_name, account_id) values
  (pg_temp.id('org'), 'Leiter', 'L', '00000000-0000-4000-8000-0000000000c1'), (pg_temp.id('org'), 'Mama', 'M', '00000000-0000-4000-8000-0000000000c2'),
  (pg_temp.id('org'), 'Kind', 'M', null), (pg_temp.id('org'), 'Fremd', 'F', '00000000-0000-4000-8000-0000000000c3'),
  (pg_temp.id('org'), 'Koch', 'K', '00000000-0000-4000-8000-0000000000c4') returning first_name as n, id)
insert into ids select n, id from p;
insert into households (organization_id, name) values (pg_temp.id('org'), 'H');
insert into household_members (organization_id, household_id, person_id, role)
select pg_temp.id('org'), (select id from households where name = 'H' and organization_id = pg_temp.id('org')), pg_temp.id(n), r::household_role
from (values ('Mama', 'guardian'), ('Kind', 'child')) v(n, r);
insert into group_memberships (organization_id, group_id, person_id, function) values
  (pg_temp.id('org'), pg_temp.id('Führungsrunde'), pg_temp.id('Leiter'), 'member'),
  (pg_temp.id('org'), pg_temp.id('Küche'), pg_temp.id('Koch'), 'member'),
  (pg_temp.id('org'), pg_temp.id('Meute'), pg_temp.id('Kind'), 'member');
insert into events (organization_id, calendar_id, title, starts_at) values
  (pg_temp.id('org'), pg_temp.id('fahrten'), 'Lager', now()), (pg_temp.id('org'), pg_temp.id('intern'), 'Planung', now()),
  (pg_temp.id('org'), null, 'Ohne Kalender', now());
insert into galleries (organization_id, title, event_id)
select pg_temp.id('org'), 'Fotos Planung', id from events where title = 'Planung' and organization_id = pg_temp.id('org');

select is((select count(*)::int from calendar_groups where calendar_id = pg_temp.id('intern') and group_id = pg_temp.id('Führungsrunde')), 1,
  'the configuration assigns a group to its calendar');
select is((select visibility from calendars where id = pg_temp.id('intern')), 'groups', 'and keeps the visibility');

set local role authenticated;
select set_config('request.jwt.claims', '{"sub": "00000000-0000-4000-8000-0000000000c1", "role": "authenticated", "sms": {"roles": {}}}', true);
select is((select count(*)::int from events where title in ('Lager', 'Planung', 'Ohne Kalender')), 3, 'a member of the assigned group sees every calendar');
select set_config('request.jwt.claims', '{"sub": "00000000-0000-4000-8000-0000000000c4", "role": "authenticated", "sms": {"roles": {}}}', true);
select is((select count(*)::int from events where title = 'Planung'), 1, 'so does a member of a subgroup');
select set_config('request.jwt.claims', '{"sub": "00000000-0000-4000-8000-0000000000c2", "role": "authenticated", "sms": {"roles": {}}}', true);
select is((select array_agg(title order by title) from events where title in ('Lager', 'Planung', 'Ohne Kalender')), array['Lager', 'Ohne Kalender'],
  'a parent of a Meute child doesn''t see the internal calendar');
select is((select count(*)::int from galleries where title = 'Fotos Planung'), 0, 'nor the gallery of its events');
select set_config('request.jwt.claims', '{"sub": "00000000-0000-4000-8000-0000000000c3", "role": "authenticated", "sms": {"roles": {}}}', true);
select is((select count(*)::int from events where title = 'Planung'), 0, 'nor a member without group');
select set_config('request.jwt.claims', '{"sub": "00000000-0000-4000-8000-0000000000c5", "role": "authenticated", "sms": {"roles": {"test-cal": ["ev"]}}}', true);
select is((select count(*)::int from events where title = 'Planung'), 1, 'editors see every calendar');

reset role;
delete from groups where id = pg_temp.id('Küche');
update calendars set visibility = 'all' where id = pg_temp.id('intern');
set local role authenticated;
select set_config('request.jwt.claims', '{"sub": "00000000-0000-4000-8000-0000000000c3", "role": "authenticated", "sms": {"roles": {}}}', true);
select is((select count(*)::int from events where title = 'Planung'), 1, 'visibility "all" shows it to everybody again');
reset role;
delete from groups where id = pg_temp.id('Führungsrunde');
select is((select count(*)::int from calendar_groups where calendar_id = pg_temp.id('intern')), 0, 'deleting a group removes its assignment');

select * from finish();
rollback;
