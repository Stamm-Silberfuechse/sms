-- Migration 0041: links on the start page, visible per group (and subgroups, families); the administration manages them. Rolled back.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select plan(11);

select app.apply_config('{"slug": "test-links", "name": "Stamm L",
  "roles": [{"key": "stafue", "name": "Stafü", "permissions": ["org.admin"]}],
  "group_kinds": [{"key": "trupp", "name": "Trupp"}, {"key": "sippe", "name": "Sippe"}],
  "groups": [{"name": "Stamm L", "children": [{"name": "Trupp Wölfe", "kind": "trupp", "children": [{"name": "Sippe Füchse", "kind": "sippe"}]},
                                                {"name": "Meute", "kind": "trupp"}]}]}');
create temp table ids (name text primary key, id uuid not null);
grant select, insert on ids to authenticated;
insert into ids select 'org', id from organizations where slug = 'test-links';
create function pg_temp.id(n text) returns uuid language sql stable as $$ select id from ids where name = n $$;
create function pg_temp.as_login(sub text, roles text default '[]') returns void language sql as $$
  select set_config('request.jwt.claims', format('{"sub": "%s", "role": "authenticated", "sms": {"roles": {"test-links": %s}}}', sub, roles), true) $$;
insert into ids select 'trupp', id from groups where name = 'Trupp Wölfe' and organization_id = pg_temp.id('org');
insert into ids select 'sippe', id from groups where name = 'Sippe Füchse' and organization_id = pg_temp.id('org');
insert into ids select 'meute', id from groups where name = 'Meute' and organization_id = pg_temp.id('org');
insert into accounts (id, name) values ('00000000-0000-4000-8000-0000000000f1', 'Truppmitglied'), ('00000000-0000-4000-8000-0000000000f2', 'Sippenmitglied'),
  ('00000000-0000-4000-8000-0000000000f3', 'Meutemitglied'), ('00000000-0000-4000-8000-0000000000f4', 'Mama Sippe'), ('00000000-0000-4000-8000-0000000000f5', 'Admin'),
  ('00000000-0000-4000-8000-0000000000f6', 'Blockiert');
with p as (insert into persons (organization_id, first_name, last_name, account_id) values
  (pg_temp.id('org'), 'Trupp', 'M', '00000000-0000-4000-8000-0000000000f1'), (pg_temp.id('org'), 'Sippe', 'M', '00000000-0000-4000-8000-0000000000f2'),
  (pg_temp.id('org'), 'Meute', 'M', '00000000-0000-4000-8000-0000000000f3'), (pg_temp.id('org'), 'Kind', 'Sippe', null),
  (pg_temp.id('org'), 'Mama', 'Sippe', '00000000-0000-4000-8000-0000000000f4'), (pg_temp.id('org'), 'Block', 'M', '00000000-0000-4000-8000-0000000000f6')
  returning first_name || ' ' || last_name as n, id) insert into ids select n, id from p;
insert into group_memberships (organization_id, group_id, person_id) values
  (pg_temp.id('org'), pg_temp.id('trupp'), pg_temp.id('Trupp M')), (pg_temp.id('org'), pg_temp.id('sippe'), pg_temp.id('Sippe M')),
  (pg_temp.id('org'), pg_temp.id('meute'), pg_temp.id('Meute M')), (pg_temp.id('org'), pg_temp.id('sippe'), pg_temp.id('Kind Sippe')),
  (pg_temp.id('org'), pg_temp.id('trupp'), pg_temp.id('Block M'));
with h as (insert into households (organization_id, name) values (pg_temp.id('org'), 'Familie S') returning id)
  insert into household_members (organization_id, household_id, person_id, role)
  select pg_temp.id('org'), h.id, pg_temp.id(n), r::household_role from h, (values ('Kind Sippe', 'child'), ('Mama Sippe', 'guardian')) v(n, r);
insert into login_blocks (organization_id, account_id) values (pg_temp.id('org'), '00000000-0000-4000-8000-0000000000f6');

set local role authenticated;
select pg_temp.as_login('00000000-0000-4000-8000-0000000000f5', '["stafue"]');
with l as (insert into portal_links (organization_id, title, url) values (pg_temp.id('org'), 'Wiki', 'https://wiki.example.org') returning id)
  insert into ids select 'wiki', id from l;
insert into portal_link_groups (organization_id, link_id, group_id) values (pg_temp.id('org'), pg_temp.id('wiki'), pg_temp.id('trupp'));
with l as (insert into portal_links (organization_id, title, url) values (pg_temp.id('org'), 'Ohne Gruppe', 'https://leer.example.org') returning id)
  insert into ids select 'leer', id from l;
select is((select count(*)::int from portal_links), 2, 'the administration sees every link');
select throws_ok(format($$insert into portal_links (organization_id, title, url) values (%L, 'X', 'http://unsicher.example')$$, pg_temp.id('org')),
  '23514', null, 'a link must start with https://');

select pg_temp.as_login('00000000-0000-4000-8000-0000000000f1');
select is((select count(*)::int from portal_links where id = pg_temp.id('wiki')), 1, 'a member of the group sees the link');
select is((select count(*)::int from portal_links where id = pg_temp.id('leer')), 0, 'a link without a group is visible to the administration only');
select pg_temp.as_login('00000000-0000-4000-8000-0000000000f2');
select is((select count(*)::int from portal_links where id = pg_temp.id('wiki')), 1, 'a member of a subgroup sees it');
select pg_temp.as_login('00000000-0000-4000-8000-0000000000f4');
select is((select count(*)::int from portal_links where id = pg_temp.id('wiki')), 1, 'so does a parent of such a member');
select pg_temp.as_login('00000000-0000-4000-8000-0000000000f3');
select is((select count(*)::int from portal_links), 0, 'a member of another group sees nothing');
select is((select count(*)::int from portal_link_groups), 0, 'nor the group assignments');
select throws_ok(format($$insert into portal_links (organization_id, title, url) values (%L, 'X', 'https://x.example')$$, pg_temp.id('org')),
  '42501', null, 'members can''t create links');
select pg_temp.as_login('00000000-0000-4000-8000-0000000000f6');
select is((select count(*)::int from portal_links), 0, 'a blocked login sees nothing');
reset role;
select is((select count(*)::int from activity_log where organization_id = pg_temp.id('org') and area = 'portal_links'), 2, 'creating links is in the activity log');

select * from finish();
rollback;
