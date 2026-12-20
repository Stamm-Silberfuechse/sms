-- Migration 0037: a login linked to a household acts for its children. Rolled back.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select plan(11);

select app.apply_config('{"slug": "test-hh", "name": "Stamm H", "roles": [
  {"key": "stafue", "name": "Stammesführung", "permissions": ["org.admin"]}]}');
create temp table ids (name text primary key, id uuid not null);
grant select on ids to authenticated;
insert into ids select 'org', id from organizations where slug = 'test-hh';
create function pg_temp.id(n text) returns uuid language sql stable as $$ select id from ids where name = n $$;
create function pg_temp.as_login(sub text, roles text default '[]') returns void language sql as $$
  select set_config('request.jwt.claims', format('{"sub": "%s", "role": "authenticated", "sms": {"roles": {"test-hh": %s}}}', sub, roles), true) $$;

insert into accounts (id, name) values ('00000000-0000-4000-8000-0000000000c1', 'Haushaltslogin'), ('00000000-0000-4000-8000-0000000000c2', 'Fremd'),
  ('00000000-0000-4000-8000-0000000000c3', 'Admin');
with h as (insert into households (organization_id, name) values (pg_temp.id('org'), 'Familie H') returning id) insert into ids select 'household', id from h;
with p as (insert into persons (organization_id, first_name, last_name) values (pg_temp.id('org'), 'Kind', 'H') returning id) insert into ids select 'kid', id from p;
with p as (insert into persons (organization_id, first_name, last_name) values (pg_temp.id('org'), 'Mutter', 'H') returning id) insert into ids select 'mother', id from p;
with p as (insert into persons (organization_id, first_name, last_name) values (pg_temp.id('org'), 'Fremdkind', 'X') returning id) insert into ids select 'other', id from p;
insert into household_members (organization_id, household_id, person_id, role) values
  (pg_temp.id('org'), pg_temp.id('household'), pg_temp.id('kid'), 'child'), (pg_temp.id('org'), pg_temp.id('household'), pg_temp.id('mother'), 'guardian');
insert into household_logins (organization_id, household_id, account_id) values (pg_temp.id('org'), pg_temp.id('household'), '00000000-0000-4000-8000-0000000000c1');

set local role authenticated;
select pg_temp.as_login('00000000-0000-4000-8000-0000000000c1');
select is((select count(*)::int from persons where id = pg_temp.id('kid')), 1, 'the household login sees the household''s child');
select is((select count(*)::int from persons where id = pg_temp.id('mother')), 0, 'but not the guardian (an adult)');
select is((select count(*)::int from persons where id = pg_temp.id('other')), 0, 'and no child of another household');
select ok(app.can_act_for(pg_temp.id('kid')) and not app.can_act_for(pg_temp.id('mother')), 'it acts for the child only');
select is((select jsonb_array_length(public.me() -> 'persons')), 1, 'me() lists the child');
select is((select public.me() -> 'households' -> 0 ->> 'name'), 'Familie H', 'and the household it is linked to');
select is((select count(*)::int from jsonb_array_elements(public.me() -> 'organizations')), 1, 'the login belongs to the organization');
select throws_ok(format($$insert into household_logins (organization_id, household_id, account_id) values (%L, %L, '00000000-0000-4000-8000-0000000000c2')$$,
  pg_temp.id('org'), pg_temp.id('household')), '42501', null, 'links are written by sms-api only');
select pg_temp.as_login('00000000-0000-4000-8000-0000000000c2');
select is((select count(*)::int from persons) + (select count(*)::int from household_logins), 0, 'someone else sees nothing');
select pg_temp.as_login('00000000-0000-4000-8000-0000000000c3', '["stafue"]');
select is((select count(*)::int from household_logins), 1, 'the administration sees the links');

reset role;
insert into login_blocks (organization_id, account_id) values (pg_temp.id('org'), '00000000-0000-4000-8000-0000000000c1');
set local role authenticated;
select pg_temp.as_login('00000000-0000-4000-8000-0000000000c1');
select is((select count(*)::int from persons), 0, 'a blocked login acts for nobody');

select * from finish();
rollback;
