-- Migration 0057: an event keeps only its topmost groups, subgroups of a group already named are dropped (#182). Rolled back.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select plan(6);

select app.apply_config('{"slug": "test-top", "name": "Stamm T", "roles": []}');
create temp table ids (name text primary key, id uuid not null);
insert into ids select 'org', id from organizations where slug = 'test-top';
create function pg_temp.id(n text) returns uuid language sql stable as $$ select id from ids where name = n $$;
create function pg_temp.groups(ev text) returns text language sql stable as $$
  select string_agg(g.name, ', ' order by g.name) from event_groups eg join groups g on g.id = eg.group_id where eg.event_id = pg_temp.id(ev) $$;

-- Meute, Trupp > Sippe A, Sippe B
with g as (insert into groups (organization_id, name) values (pg_temp.id('org'), 'Meute') returning id) insert into ids select 'meute', id from g;
with g as (insert into groups (organization_id, name) values (pg_temp.id('org'), 'Trupp') returning id) insert into ids select 'trupp', id from g;
with g as (insert into groups (organization_id, parent_id, name) values (pg_temp.id('org'), pg_temp.id('trupp'), 'Sippe A') returning id) insert into ids select 'sippe_a', id from g;
with g as (insert into groups (organization_id, parent_id, name) values (pg_temp.id('org'), pg_temp.id('trupp'), 'Sippe B') returning id) insert into ids select 'sippe_b', id from g;
with e as (insert into events (organization_id, title, starts_at) values (pg_temp.id('org'), 'Eins', now()) returning id) insert into ids select 'one', id from e;
with e as (insert into events (organization_id, title, starts_at) values (pg_temp.id('org'), 'Zwei', now()) returning id) insert into ids select 'two', id from e;
with e as (insert into events (organization_id, title, starts_at) values (pg_temp.id('org'), 'Drei', now()) returning id) insert into ids select 'three', id from e;

insert into event_groups (organization_id, event_id, group_id) values
  (pg_temp.id('org'), pg_temp.id('one'), pg_temp.id('trupp')), (pg_temp.id('org'), pg_temp.id('one'), pg_temp.id('sippe_a')),
  (pg_temp.id('org'), pg_temp.id('one'), pg_temp.id('meute'));
select is(pg_temp.groups('one'), 'Meute, Trupp', 'a subgroup after its group is not added');

insert into event_groups (organization_id, event_id, group_id) values
  (pg_temp.id('org'), pg_temp.id('two'), pg_temp.id('sippe_a')), (pg_temp.id('org'), pg_temp.id('two'), pg_temp.id('sippe_b'));
select is(pg_temp.groups('two'), 'Sippe A, Sippe B', 'sibling subgroups stay');
insert into event_groups (organization_id, event_id, group_id) values (pg_temp.id('org'), pg_temp.id('two'), pg_temp.id('trupp'));
select is(pg_temp.groups('two'), 'Trupp', 'adding the group drops its subgroups');

insert into event_groups (organization_id, event_id, group_id) values
  (pg_temp.id('org'), pg_temp.id('three'), pg_temp.id('meute')), (pg_temp.id('org'), pg_temp.id('three'), pg_temp.id('sippe_b'));
select is(pg_temp.groups('three'), 'Meute, Sippe B', 'groups of different branches stay');
update groups set parent_id = pg_temp.id('meute') where id = pg_temp.id('trupp');
select is(pg_temp.groups('three'), 'Meute', 'moving a branch below a named group tidies up');
select is(pg_temp.groups('one'), 'Meute', 'also on other events');

select * from finish();
rollback;
