-- Migration 0059: org_positions and org_chart() (#195). Rolled back.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select plan(8);

select app.apply_config('{"slug": "test-oc", "name": "Stamm O",
  "roles": [{"key": "leitung", "name": "Leitung", "permissions": ["groups.write"]}]}');
create temp table ids (name text primary key, id uuid not null);
grant select on ids to authenticated;
insert into ids select 'org', id from organizations where slug = 'test-oc';
create function pg_temp.id(n text) returns uuid language sql stable as $$ select id from ids where name = n $$;
grant execute on function pg_temp.id(text) to authenticated;
insert into accounts (id) values ('00000000-0000-4000-8000-0000000000d1'), ('00000000-0000-4000-8000-0000000000d2'),
  ('00000000-0000-4000-8000-0000000000d3');
with g as (insert into groups (organization_id, name) values (pg_temp.id('org'), 'Meute') returning id) insert into ids select 'meute', id from g;
with p as (insert into persons (organization_id, first_name, last_name, account_id) values (pg_temp.id('org'), 'Lea', 'Leitung', '00000000-0000-4000-8000-0000000000d1') returning id) insert into ids select 'lea', id from p;
with p as (insert into persons (organization_id, first_name, last_name) values (pg_temp.id('org'), 'Sven', 'Stamm') returning id) insert into ids select 'sven', id from p;
with p as (insert into persons (organization_id, first_name, last_name, status, member_until) values (pg_temp.id('org'), 'Fritz', 'Früher', 'former', current_date) returning id) insert into ids select 'fritz', id from p;
insert into group_memberships (organization_id, group_id, person_id, function) values
  (pg_temp.id('org'), pg_temp.id('meute'), pg_temp.id('lea'), 'leader'),
  (pg_temp.id('org'), pg_temp.id('meute'), pg_temp.id('fritz'), 'leader'),
  (pg_temp.id('org'), pg_temp.id('meute'), pg_temp.id('sven'), 'member');
insert into org_positions (organization_id, person_id, title) values (pg_temp.id('org'), pg_temp.id('sven'), 'Stammesführung');

-- a member without any rights sees the chart
set local role authenticated;
select set_config('request.jwt.claims', '{"sub": "00000000-0000-4000-8000-0000000000d1", "role": "authenticated", "sms": {"roles": {}}}', true);
select is((public.org_chart(pg_temp.id('org')) -> 'positions' -> 0 ->> 'title') || ': ' || (public.org_chart(pg_temp.id('org')) -> 'positions' -> 0 ->> 'first_name'),
  'Stammesführung: Sven', 'a member sees the office with its person');
select is(public.org_chart(pg_temp.id('org')) -> 'leaders' -> 0 ->> 'first_name', 'Lea', 'and the leaders of the groups');
select is(jsonb_array_length(public.org_chart(pg_temp.id('org')) -> 'leaders'), 1, 'former members are left out');
select throws_ok(format($$insert into org_positions (organization_id, person_id, title) values (%L, %L, 'Kassenwart')$$, pg_temp.id('org'), pg_temp.id('lea')),
  '42501', null, 'but may not add an office');

-- a stranger sees nothing
select set_config('request.jwt.claims', '{"sub": "00000000-0000-4000-8000-0000000000d2", "role": "authenticated", "sms": {"roles": {}}}', true);
select throws_ok(format($$select public.org_chart(%L)$$, pg_temp.id('org')), '42501', null, 'a stranger is refused');

-- whoever edits groups maintains the offices
select set_config('request.jwt.claims', '{"sub": "00000000-0000-4000-8000-0000000000d3", "role": "authenticated", "sms": {"roles": {"test-oc": ["leitung"]}}}', true);
select lives_ok(format($$insert into org_positions (organization_id, person_id, title) values (%L, %L, 'Kassenwart')$$, pg_temp.id('org'), pg_temp.id('lea')), 'groups.write adds an office');
select throws_ok(format($$insert into org_positions (organization_id, person_id, title) values (%L, %L, '  ')$$, pg_temp.id('org'), pg_temp.id('lea')), '23514', null, 'an office needs a title');

reset role;
delete from groups where id = pg_temp.id('meute');
delete from persons where id = pg_temp.id('sven');
select is((select count(*)::int from org_positions where organization_id = pg_temp.id('org')), 1, 'offices of a deleted person are gone');

select * from finish();
rollback;
