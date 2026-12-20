-- Migration 0046: announcements are visible to their groups' audience (like events), expired ones only to writers, links are checked. Rolled back.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select plan(12);

select app.apply_config('{"slug": "test-ann", "name": "Stamm N",
  "roles": [{"key": "ankuendigung", "name": "Ankündigungen", "permissions": ["announcements.write"]}, {"key": "kasse", "name": "Kasse", "permissions": ["fees.write"]}],
  "group_kinds": [{"key": "trupp", "name": "Trupp"}, {"key": "sippe", "name": "Sippe"}],
  "groups": [{"name": "Stamm N", "children": [{"name": "Trupp Wölfe", "kind": "trupp", "children": [{"name": "Sippe Füchse", "kind": "sippe"}]},
                                                {"name": "Rover", "kind": "trupp"}]}]}');
create temp table ids (name text primary key, id uuid not null);
grant select, insert on ids to authenticated;
insert into ids select 'org', id from organizations where slug = 'test-ann';
create function pg_temp.id(n text) returns uuid language sql stable as $$ select id from ids where name = n $$;
create function pg_temp.as_login(sub text, roles text default '[]') returns void language sql as $$
  select set_config('request.jwt.claims', format('{"sub": "%s", "role": "authenticated", "sms": {"roles": {"test-ann": %s}}}', sub, roles), true) $$;
insert into ids select 'trupp', id from groups where name = 'Trupp Wölfe' and organization_id = pg_temp.id('org');
insert into ids select 'sippe', id from groups where name = 'Sippe Füchse' and organization_id = pg_temp.id('org');
insert into ids select 'rover', id from groups where name = 'Rover' and organization_id = pg_temp.id('org');
insert into accounts (id, name) values ('00000000-0000-4000-8000-0000000000b1', 'Mama Sippe'), ('00000000-0000-4000-8000-0000000000b2', 'Mama Rover'),
  ('00000000-0000-4000-8000-0000000000b3', 'Schreiber'), ('00000000-0000-4000-8000-0000000000b4', 'Kasse');
with p as (insert into persons (organization_id, first_name, last_name, account_id) values
  (pg_temp.id('org'), 'Kind', 'Sippe', null), (pg_temp.id('org'), 'Mama', 'Sippe', '00000000-0000-4000-8000-0000000000b1'),
  (pg_temp.id('org'), 'Kind', 'Rover', null), (pg_temp.id('org'), 'Mama', 'Rover', '00000000-0000-4000-8000-0000000000b2')
  returning first_name || ' ' || last_name as n, id) insert into ids select n, id from p;
insert into group_memberships (organization_id, group_id, person_id, function) values
  (pg_temp.id('org'), pg_temp.id('sippe'), pg_temp.id('Kind Sippe'), 'member'), (pg_temp.id('org'), pg_temp.id('rover'), pg_temp.id('Kind Rover'), 'member');
with h as (insert into households (organization_id, name) values (pg_temp.id('org'), 'F1') returning id)
  insert into household_members (organization_id, household_id, person_id, role)
  select pg_temp.id('org'), h.id, pg_temp.id(n), r::household_role from h, (values ('Kind Sippe', 'child'), ('Mama Sippe', 'guardian')) v(n, r);
with h as (insert into households (organization_id, name) values (pg_temp.id('org'), 'F2') returning id)
  insert into household_members (organization_id, household_id, person_id, role)
  select pg_temp.id('org'), h.id, pg_temp.id(n), r::household_role from h, (values ('Kind Rover', 'child'), ('Mama Rover', 'guardian')) v(n, r);
with a as (insert into announcements (organization_id, title, visible_until) values
  (pg_temp.id('org'), 'Für den Trupp', null), (pg_temp.id('org'), 'Für alle', null), (pg_temp.id('org'), 'Abgelaufen', now() - interval '1 day'),
  (pg_temp.id('org'), 'Später', null) returning title, id) insert into ids select title, id from a;
update announcements set visible_from = now() + interval '2 days' where id = pg_temp.id('Später');
insert into announcement_groups (organization_id, announcement_id, group_id) values (pg_temp.id('org'), pg_temp.id('Für den Trupp'), pg_temp.id('trupp'));

set local role authenticated;
select pg_temp.as_login('00000000-0000-4000-8000-0000000000b1');
select is((select string_agg(title, ',' order by title) from announcements), 'Für alle,Für den Trupp', 'a parent of a child in a subgroup sees the Trupp announcement and the one for everybody, not expired or future ones');
select is((select count(*)::int from announcement_groups), 1, 'and its groups');
select pg_temp.as_login('00000000-0000-4000-8000-0000000000b2');
select is((select string_agg(title, ',' order by title) from announcements), 'Für alle', 'a parent of a Rover sees only the one for everybody');
select is((select count(*)::int from announcement_groups), 0, 'no groups of announcements it cannot see');
select pg_temp.as_login('00000000-0000-4000-8000-0000000000b3', '["ankuendigung"]');
select is((select count(*)::int from announcements), 4, 'announcements.write sees all, expired and future too');
select lives_ok(format($$insert into announcements (organization_id, title, links) values (%L, 'Neu', '[{"label": "Zur Anmeldung", "url": "/anmeldung/x"}, {"label": "Extern", "url": "https://example.org/a"}]')$$, pg_temp.id('org')), 'a writer creates one with an internal and an external link');
select throws_ok(format($$insert into announcements (organization_id, title, links) values (%L, 'Böse', '[{"label": "Klick", "url": "javascript:alert(1)"}]')$$, pg_temp.id('org')),
  '23514', null, 'javascript: is refused');
select throws_ok(format($$insert into announcements (organization_id, title, links) values (%L, 'Böse', '[{"label": "Klick", "url": "//evil.example"}]')$$, pg_temp.id('org')),
  '23514', null, 'so is a protocol-relative address');
select throws_ok(format($$insert into announcements (organization_id, title, links) values (%L, 'Viele', '[%s]')$$, pg_temp.id('org'),
  (select string_agg('{"label": "L", "url": "/x"}', ',') from generate_series(1, 6))), '23514', null, 'more than 5 links are refused');
select pg_temp.as_login('00000000-0000-4000-8000-0000000000b1');
select throws_ok(format($$insert into announcements (organization_id, title) values (%L, 'Ich')$$, pg_temp.id('org')), '42501', null, 'others can''t create');
select pg_temp.as_login('00000000-0000-4000-8000-0000000000b4', '["kasse"]');
select is((select count(*)::int from announcements), 2, 'a member with another role sees the two current announcements for everybody');
reset role;
select is((select count(*)::int from announcements where title = 'Neu'), 1, 'the writer''s announcement is stored');
select * from finish();
rollback;
