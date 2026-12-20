-- Mein Konto → Auf der Website (#276): a login sees where it and its children would appear, and nobody else. Rolled back.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select plan(6);

select app.apply_config('{"slug": "test-wa", "name": "Stamm WA"}');
create temp table ids (name text primary key, id uuid not null);
grant select on ids to authenticated;
insert into ids select 'org', id from organizations where slug = 'test-wa';
create function pg_temp.id(n text) returns uuid language sql stable as $$ select id from ids where name = n $$;
grant execute on function pg_temp.id(text) to authenticated;
insert into accounts (id) values ('00000000-0000-4000-8000-0000000000f1'), ('00000000-0000-4000-8000-0000000000f2');
with g as (insert into groups (organization_id, name) values (pg_temp.id('org'), 'Sippe') returning id) insert into ids select 'sippe', id from g;
with g as (insert into groups (organization_id, name) values (pg_temp.id('org'), 'Intern') returning id) insert into ids select 'intern', id from g;
with p as (insert into persons (organization_id, first_name, last_name, account_id) values (pg_temp.id('org'), 'Mama', 'M', '00000000-0000-4000-8000-0000000000f1') returning id) insert into ids select 'mama', id from p;
with p as (insert into persons (organization_id, first_name, last_name) values (pg_temp.id('org'), 'Kind', 'M') returning id) insert into ids select 'kind', id from p;
with h as (insert into households (organization_id, name) values (pg_temp.id('org'), 'M') returning id) insert into ids select 'h', id from h;
insert into household_members (organization_id, household_id, person_id, role) values
  (pg_temp.id('org'), pg_temp.id('h'), pg_temp.id('mama'), 'guardian'), (pg_temp.id('org'), pg_temp.id('h'), pg_temp.id('kind'), 'child');
insert into group_memberships (organization_id, group_id, person_id, function) values
  (pg_temp.id('org'), pg_temp.id('sippe'), pg_temp.id('kind'), 'member'), (pg_temp.id('org'), pg_temp.id('intern'), pg_temp.id('mama'), 'leader');
insert into group_website (organization_id, group_id, visible, show_members) values (pg_temp.id('org'), pg_temp.id('sippe'), true, true);
insert into org_positions (organization_id, person_id, title) values (pg_temp.id('org'), pg_temp.id('mama'), 'Kasse');

set local role authenticated;
select set_config('request.jwt.claims', '{"sub": "00000000-0000-4000-8000-0000000000f1", "role": "authenticated", "sms": {"roles": {"test-wa": []}}}', true);
create temp table e as select public.my_website_entries(pg_temp.id('org')) as d;
select is((select jsonb_array_length(d) from e), 2, 'the parent sees itself and the child');
select is((select x -> 'places' from e, jsonb_array_elements(d) x where x ->> 'first_name' = 'Mama'), '["Kasse"]'::jsonb,
  'an office counts, a group that is not on the website does not');
select is((select x -> 'places' from e, jsonb_array_elements(d) x where x ->> 'first_name' = 'Kind'), '["Mitglied · Sippe"]'::jsonb, 'the child as a member');
select lives_ok($$insert into person_website (organization_id, person_id, consent, name_format) values (pg_temp.id('org'), pg_temp.id('kind'), true, 'full')$$,
  'the parent agrees for the child');
select is((select (x ->> 'consent')::boolean from jsonb_array_elements(public.my_website_entries(pg_temp.id('org'))) x where x ->> 'first_name' = 'Kind'), true, 'and sees it');

select set_config('request.jwt.claims', '{"sub": "00000000-0000-4000-8000-0000000000f2", "role": "authenticated", "sms": {"roles": {"test-wa": []}}}', true);
select is(public.my_website_entries(pg_temp.id('org')), '[]'::jsonb, 'another login sees nothing of them');

select * from finish();
rollback;
