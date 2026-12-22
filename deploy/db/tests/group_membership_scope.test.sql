-- Migration 0066: a leader writes group memberships only for people they can read (#253). Rolled back.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select set_config('sms.via_api', 'on', true);  -- writes of encrypted columns as sms-api does them (#12)
select plan(7);

select app.apply_config('{"slug": "test-gm", "name": "Stamm G",
  "roles": [{"key": "stafue", "name": "Stammesführung", "permissions": ["groups.write", "persons.read"]}],
  "groups": [{"name": "Stamm G", "children": [{"name": "Falken"}, {"name": "Wölfe"}, {"name": "Rover"}]}]}');
create temp table ids (name text primary key, id uuid not null);
grant select on ids to authenticated;
insert into ids select 'org', id from organizations where slug = 'test-gm';
insert into ids select name, id from groups where organization_id = (select id from ids where name = 'org');
create function pg_temp.id(n text) returns uuid language sql stable as $$ select id from ids where name = n $$;
grant execute on function pg_temp.id(text) to authenticated;
insert into accounts (id) values ('00000000-0000-4000-8000-0000000000b1'), ('00000000-0000-4000-8000-0000000000b2');
with p as (
  insert into persons (organization_id, first_name, last_name, account_id) values
    (pg_temp.id('org'), 'Lea', 'Leiterin', '00000000-0000-4000-8000-0000000000b1'),
    (pg_temp.id('org'), 'Kim', 'Eins', null),
    (pg_temp.id('org'), 'Ben', 'Zwei', null),
    (pg_temp.id('org'), 'Ole', 'Drei', null)
  returning first_name, id)
insert into ids select first_name, id from p;
insert into group_memberships (organization_id, group_id, person_id, function) values
  (pg_temp.id('org'), pg_temp.id('Falken'), pg_temp.id('Lea'), 'leader'),
  (pg_temp.id('org'), pg_temp.id('Wölfe'), pg_temp.id('Lea'), 'leader'),
  (pg_temp.id('org'), pg_temp.id('Falken'), pg_temp.id('Kim'), 'member'),
  (pg_temp.id('org'), pg_temp.id('Rover'), pg_temp.id('Ben'), 'member');

set local role authenticated;
select set_config('request.jwt.claims', '{"sub": "00000000-0000-4000-8000-0000000000b1", "role": "authenticated", "sms": {"roles": {}}}', true);
select set_config('request.headers', '{}', true);

select throws_ok(format($$insert into group_memberships (organization_id, group_id, person_id) values (%L, %L, %L)$$,
  pg_temp.id('org'), pg_temp.id('Falken'), pg_temp.id('Ben')), '42501', null, 'a leader can not take in somebody they can not see');
select is((select count(*)::int from person_details), 0, 'and the health sheet stays closed');
select lives_ok(format($$insert into group_memberships (organization_id, group_id, person_id) values (%L, %L, %L)$$,
  pg_temp.id('org'), pg_temp.id('Wölfe'), pg_temp.id('Kim')), 'a leader of two groups moves a child they see into the other group');
select lives_ok(format($$delete from group_memberships where group_id = %L and person_id = %L$$, pg_temp.id('Wölfe'), pg_temp.id('Kim')),
  'and takes them out again');
select is((select count(*)::int from group_memberships where person_id = pg_temp.id('Ben')), 0, 'the group of the unseen child stays out of reach');

select set_config('request.jwt.claims', '{"sub": "00000000-0000-4000-8000-0000000000b2", "role": "authenticated", "sms": {"roles": {"test-gm": ["stafue"]}}}', true);
select lives_ok(format($$insert into group_memberships (organization_id, group_id, person_id) values (%L, %L, %L)$$,
  pg_temp.id('org'), pg_temp.id('Falken'), pg_temp.id('Ole')), 'groups.write still assigns everybody');
select is((select count(*)::int from group_memberships where person_id = pg_temp.id('Ole')), 1, 'and it is stored');

select * from finish();
rollback;
