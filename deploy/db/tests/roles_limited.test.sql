-- Migration 0067: roles are edited within one's own rights (#251). Rolled back.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select plan(16);

select app.apply_config('{"slug": "test-rl", "name": "Stamm R",
  "roles": [{"key": "admin", "name": "Administrator", "permissions": ["all"]},
            {"key": "stafue", "name": "Stammesführung", "permissions": ["org.admin", "groups.write", "persons.read"]},
            {"key": "kasse", "name": "Kasse", "permissions": ["fees.read", "bank.read"]},
            {"key": "leitung", "name": "Leitung", "permissions": ["groups.read"]}]}');
create temp table ids (name text primary key, id uuid not null);
grant select on ids to authenticated;
insert into ids select 'org', id from organizations where slug = 'test-rl';
create function pg_temp.id(n text) returns uuid language sql stable as $$ select id from ids where name = n $$;
grant execute on function pg_temp.id(text) to authenticated;
insert into accounts (id) values ('00000000-0000-4000-8000-0000000000a5'), ('00000000-0000-4000-8000-0000000000a6');
update roles set authentik_group = '11111111-1111-4111-8111-111111111111' where key = 'leitung';

set local role authenticated;
select set_config('request.jwt.claims', '{"sub": "00000000-0000-4000-8000-0000000000a5", "role": "authenticated", "sms": {"roles": {"test-rl": ["stafue"]}}}', true);
select set_config('request.headers', '{}', true);

select throws_ok($$update roles set permissions = permissions || '{all}' where key = 'stafue'$$, '42501', null, 'the Stammesführung can not give its role "all"');
select throws_ok($$update roles set permissions = permissions || '{bank.read}' where key = 'stafue'$$, '42501', null, 'nor bank rights');
select ok(not app.can(pg_temp.id('org'), 'bank.read'), 'and has none');
select throws_ok($$update roles set permissions = '{}' where key = 'admin'$$, '42501', null, 'it can not touch the administrator role');
select throws_ok($$update roles set permissions = '{fees.read}' where key = 'kasse'$$, '42501', null, 'nor the Kasse (rights it does not have itself)');
select throws_ok($$update roles set authentik_group = '22222222-2222-4222-8222-222222222222' where key = 'leitung'$$, '42501', null, 'the Authentik group of a role is not writable');
select throws_ok($$update roles set key = 'leitung2' where key = 'leitung'$$, '42501', null, 'nor the key');
select lives_ok($$update roles set permissions = '{groups.write, persons.read}', name = 'Leitung+' where key = 'leitung'$$, 'a role inside its own rights is edited');
select lives_ok($$update roles set permissions = '{org.admin, groups.write}' where key = 'stafue'$$, 'it may take rights from its own role');
select throws_ok($$insert into roles (organization_id, key, name, permissions, authentik_group) select organization_id, 'neu', 'Neu', '{}', gen_random_uuid() from roles where key = 'kasse'$$,
  '42501', null, 'a new role can not name an Authentik group');
select throws_ok($$insert into roles (organization_id, key, name, permissions) select organization_id, 'neu', 'Neu', '{bank.write}' from roles where key = 'kasse'$$,
  '42501', null, 'nor carry rights the creator lacks');
select lives_ok($$insert into roles (organization_id, key, name, permissions) select organization_id, 'neu', 'Neu', '{groups.read}' from roles where key = 'kasse'$$,
  'but a role with smaller rights is created');
select throws_ok($$delete from roles where key = 'admin'$$, '42501', null, 'the administrator role can not be deleted');

select set_config('request.jwt.claims', '{"sub": "00000000-0000-4000-8000-0000000000a6", "role": "authenticated", "sms": {"roles": {"test-rl": ["admin"]}}}', true);
select lives_ok($$update roles set permissions = '{fees.read}' where key = 'kasse'$$, 'an administrator edits any role');
select lives_ok($$update roles set permissions = permissions || '{all}' where key = 'stafue'$$, 'and may give "all"');
select throws_ok($$truncate public.roles$$, '42501', null, 'logged-in users can not truncate tables');

select * from finish();
rollback;
