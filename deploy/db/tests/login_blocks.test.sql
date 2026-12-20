-- A blocked login keeps signing in to Authentik but sees nothing in the organization (roles and persons gone). Rolled back.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select plan(9);

select app.apply_config('{"slug": "test-block", "name": "Stamm B", "roles": [{"key": "pw", "name": "Mitglieder", "permissions": ["persons.write"]}]}');
create temp table ids (name text primary key, id uuid not null);
grant select on ids to authenticated;
insert into ids select 'org', id from organizations where slug = 'test-block';
create function pg_temp.id(n text) returns uuid language sql stable as $$ select id from ids where name = n $$;
insert into accounts (id, name) values ('00000000-0000-4000-8000-0000000000f1', 'Eltern'), ('00000000-0000-4000-8000-0000000000f2', 'Leitung');
with p as (insert into persons (organization_id, first_name, last_name, account_id) values
  (pg_temp.id('org'), 'Eltern', 'B', '00000000-0000-4000-8000-0000000000f1') returning id)
insert into ids select 'person', id from p;

set local role authenticated;
select set_config('request.jwt.claims', '{"sub": "00000000-0000-4000-8000-0000000000f1", "role": "authenticated", "sms": {"roles": {}}}', true);
select is((select count(*)::int from persons), 1, 'before: the login sees its own person');
select set_config('request.jwt.claims', '{"sub": "00000000-0000-4000-8000-0000000000f2", "role": "authenticated", "sms": {"roles": {"test-block": ["pw"]}}}', true);
select ok(app.can(pg_temp.id('org'), 'persons.write'), 'before: the role grants its permission');

reset role;
insert into login_blocks (organization_id, account_id) values
  (pg_temp.id('org'), '00000000-0000-4000-8000-0000000000f1'), (pg_temp.id('org'), '00000000-0000-4000-8000-0000000000f2');

set local role authenticated;
select set_config('request.jwt.claims', '{"sub": "00000000-0000-4000-8000-0000000000f1", "role": "authenticated", "sms": {"roles": {}}}', true);
select is((select count(*)::int from persons), 0, 'blocked: the own person is gone');
select ok(not app.is_member(pg_temp.id('org')), 'and the membership');
select is(jsonb_array_length(public.me() -> 'organizations'), 0, 'me() lists no organization');
select set_config('request.jwt.claims', '{"sub": "00000000-0000-4000-8000-0000000000f2", "role": "authenticated", "sms": {"roles": {"test-block": ["pw"]}}}', true);
select ok(not app.can(pg_temp.id('org'), 'persons.write'), 'a blocked role holder loses the permission');
select is((select count(*)::int from login_blocks), 0, 'the block table shows nothing to logins');

select set_config('request.jwt.claims', '{"sub": "00000000-0000-4000-8000-0000000000f2", "role": "authenticated", "sms": {"admin": true, "roles": {}}}', true);
select ok(app.can(pg_temp.id('org'), 'persons.write'), 'platform administrators are never blocked');

reset role;
delete from login_blocks where account_id = '00000000-0000-4000-8000-0000000000f1';
set local role authenticated;
select set_config('request.jwt.claims', '{"sub": "00000000-0000-4000-8000-0000000000f1", "role": "authenticated", "sms": {"roles": {}}}', true);
select is((select count(*)::int from persons), 1, 'unblocking restores the access');

select * from finish();
rollback;
