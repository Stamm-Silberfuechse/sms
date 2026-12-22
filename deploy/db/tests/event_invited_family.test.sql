-- Migration 0038: which members of a family are invited to an event (group or subgroup), not registered yet. Rolled back.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select set_config('sms.via_api', 'on', true);  -- writes of encrypted columns as sms-api does them (#12)
select plan(7);

select app.apply_config('{"slug": "test-inv", "name": "Stamm I", "roles": []}');
create temp table ids (name text primary key, id uuid not null);
grant select on ids to authenticated;
insert into ids select 'org', id from organizations where slug = 'test-inv';
create function pg_temp.id(n text) returns uuid language sql stable as $$ select id from ids where name = n $$;
create function pg_temp.as_login(sub text) returns void language sql as $$
  select set_config('request.jwt.claims', format('{"sub": "%s", "role": "authenticated"}', sub), true) $$;

insert into accounts (id, name) values ('00000000-0000-4000-8000-0000000000e1', 'Mutter'), ('00000000-0000-4000-8000-0000000000e2', 'Fremd');
-- Stamm > Meute, Stamm > Trupp > Sippe
with g as (insert into groups (organization_id, name) values (pg_temp.id('org'), 'Stamm') returning id) insert into ids select 'stamm', id from g;
with g as (insert into groups (organization_id, parent_id, name) values (pg_temp.id('org'), pg_temp.id('stamm'), 'Meute') returning id) insert into ids select 'meute', id from g;
with g as (insert into groups (organization_id, parent_id, name) values (pg_temp.id('org'), pg_temp.id('stamm'), 'Trupp') returning id) insert into ids select 'trupp', id from g;
with g as (insert into groups (organization_id, parent_id, name) values (pg_temp.id('org'), pg_temp.id('trupp'), 'Sippe') returning id) insert into ids select 'sippe', id from g;
with p as (insert into persons (organization_id, first_name, last_name, account_id) values (pg_temp.id('org'), 'Mutter', 'F', '00000000-0000-4000-8000-0000000000e1') returning id) insert into ids select 'mother', id from p;
with p as (insert into persons (organization_id, first_name, last_name, birthday) values (pg_temp.id('org'), 'Wolf', 'F', '2017-01-01') returning id) insert into ids select 'wolf', id from p;
with p as (insert into persons (organization_id, first_name, last_name, birthday) values (pg_temp.id('org'), 'Sippling', 'F', '2012-01-01') returning id) insert into ids select 'sippling', id from p;
with p as (insert into persons (organization_id, first_name, last_name) values (pg_temp.id('org'), 'Fremdkind', 'X') returning id) insert into ids select 'other', id from p;
with h as (insert into households (organization_id, name) values (pg_temp.id('org'), 'Familie F') returning id) insert into ids select 'house', id from h;
insert into household_members (organization_id, household_id, person_id, role) values
  (pg_temp.id('org'), pg_temp.id('house'), pg_temp.id('mother'), 'guardian'), (pg_temp.id('org'), pg_temp.id('house'), pg_temp.id('wolf'), 'child'),
  (pg_temp.id('org'), pg_temp.id('house'), pg_temp.id('sippling'), 'child');
insert into group_memberships (organization_id, group_id, person_id, function) values
  (pg_temp.id('org'), pg_temp.id('meute'), pg_temp.id('wolf'), 'member'), (pg_temp.id('org'), pg_temp.id('sippe'), pg_temp.id('sippling'), 'member'),
  (pg_temp.id('org'), pg_temp.id('meute'), pg_temp.id('other'), 'member');
with e as (insert into events (organization_id, title, starts_at) values (pg_temp.id('org'), 'Truppfahrt', now() + interval '10 days') returning id) insert into ids select 'trupp-event', id from e;
with e as (insert into events (organization_id, title, starts_at) values (pg_temp.id('org'), 'Stammesfest', now() + interval '10 days') returning id) insert into ids select 'stamm-event', id from e;
with e as (insert into events (organization_id, title, starts_at) values (pg_temp.id('org'), 'Offen', now() + interval '10 days') returning id) insert into ids select 'open-event', id from e;
insert into event_groups (organization_id, event_id, group_id) values
  (pg_temp.id('org'), pg_temp.id('trupp-event'), pg_temp.id('trupp')), (pg_temp.id('org'), pg_temp.id('stamm-event'), pg_temp.id('stamm'));

set local role authenticated;
select pg_temp.as_login('00000000-0000-4000-8000-0000000000e1');
select results_eq(format('select * from event_invited_family(%L)', pg_temp.id('trupp-event')), format('values (%L::uuid)', pg_temp.id('sippling')),
  'invited to the Trupp: only the child in a subgroup of the Trupp, not the one in the Meute');
select results_eq(format('select id from event_invited_family(%L) as t(id) order by id::text', pg_temp.id('stamm-event')),
  format('select id from (values (%L::uuid), (%L::uuid)) v(id) order by id::text', pg_temp.id('wolf'), pg_temp.id('sippling')),
  'invited to the whole Stamm: both children (members of subgroups)');
select is((select count(*)::int from event_invited_family(pg_temp.id('open-event'))), 0, 'an event without groups invites nobody by itself');
select is((select count(*)::int from event_invited_family(pg_temp.id('stamm-event')) where event_invited_family = pg_temp.id('other')), 0, 'never someone else''s child');
reset role;
with s as (insert into registration_submissions (organization_id, event_id, contact_name, contact_email)
  values (pg_temp.id('org'), pg_temp.id('stamm-event'), 'Mutter F', 'm@example.invalid') returning id)
insert into event_registrations (organization_id, event_id, submission_id, first_name, last_name, person_id, status)
select pg_temp.id('org'), pg_temp.id('stamm-event'), s.id, 'Wolf', 'F', pg_temp.id('wolf'), 'registered' from s;
set local role authenticated;
select pg_temp.as_login('00000000-0000-4000-8000-0000000000e1');
select results_eq(format('select * from event_invited_family(%L)', pg_temp.id('stamm-event')), format('values (%L::uuid)', pg_temp.id('sippling')),
  'a child who is registered already is not suggested again');
reset role;
update event_registrations set status = 'cancelled';
set local role authenticated;
select pg_temp.as_login('00000000-0000-4000-8000-0000000000e1');
select is((select count(*)::int from event_invited_family(pg_temp.id('stamm-event'))), 2, 'a cancelled registration counts as not registered');
select pg_temp.as_login('00000000-0000-4000-8000-0000000000e2');
select is((select count(*)::int from event_invited_family(pg_temp.id('stamm-event'))), 0, 'a login without family gets nothing');

select * from finish();
rollback;
