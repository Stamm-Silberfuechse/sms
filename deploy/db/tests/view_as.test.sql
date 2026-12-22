-- Migration 0060: an administrator looks at the app as another role (#191). Rolled back.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select plan(26);

select app.apply_config('{"slug": "test-va", "name": "Stamm V",
  "roles": [{"key": "admin", "name": "Administrator", "permissions": ["all"]},
            {"key": "leitung", "name": "Leitung", "permissions": ["groups.write"]},
            {"key": "kasse", "name": "Kasse", "permissions": ["fees.read"]},
            {"key": "stafue", "name": "Stammesführung", "permissions": ["org.admin", "groups.write"]}]}');
create temp table ids (name text primary key, id uuid not null);
grant select on ids to authenticated;
insert into ids select 'org', id from organizations where slug = 'test-va';
create function pg_temp.id(n text) returns uuid language sql stable as $$ select id from ids where name = n $$;
grant execute on function pg_temp.id(text) to authenticated;
insert into accounts (id) values ('00000000-0000-4000-8000-0000000000e1'), ('00000000-0000-4000-8000-0000000000e2'), ('00000000-0000-4000-8000-0000000000e3');

set local role authenticated;
-- an administrator of the organization (role "admin")
select set_config('request.jwt.claims', '{"sub": "00000000-0000-4000-8000-0000000000e1", "role": "authenticated", "sms": {"roles": {"test-va": ["admin"]}}}', true);
select set_config('request.headers', '{}', true);
select ok(app.can(pg_temp.id('org'), 'fees.write'), 'an administrator may everything');
select is((public.view_as_info() ->> 'allowed')::boolean, true, 'and may swap');
select is(jsonb_array_length(public.view_as_info() -> 'options'), 3, 'the other roles are on offer, not the administrator''s own');

select set_config('request.headers', '{"x-sms-view-as": "leitung"}', true);
select ok(app.can(pg_temp.id('org'), 'groups.write'), 'as Leitung: what Leitung may');
select ok(not app.can(pg_temp.id('org'), 'fees.read'), 'but nothing else');
select is(app.my_roles(pg_temp.id('org')), array['leitung'], 'the role list is the chosen one');
select is(public.view_as_info() ->> 'current', 'leitung', 'the switch knows what is shown');
select ok(current_setting('sms.view_as_roles', true)::jsonb ? pg_temp.id('org')::text, 'the swapped roles are worked out once per request (#38)');
select set_config('request.headers', '{"x-sms-view-as": "kasse"}', true);
select is(app.my_roles(pg_temp.id('org')), array['kasse'], 'another swap in the same transaction is not answered from that');
select set_config('request.headers', '{"x-sms-view-as": "leitung"}', true);

select set_config('request.headers', '{"x-sms-view-as": "member"}', true);
select ok(not app.can(pg_temp.id('org'), 'groups.write'), 'as member: no rights');
select ok(app.is_member(pg_temp.id('org')), 'but still in the organization');

select set_config('request.headers', '{"x-sms-view-as": "nonsense"}', true);
select ok(not app.can(pg_temp.id('org'), 'groups.write'), 'an unknown role gives no rights');

-- the claim (sms-api) works like the header
select set_config('request.headers', '{}', true);
select set_config('request.jwt.claims', '{"sub": "00000000-0000-4000-8000-0000000000e1", "role": "authenticated", "view_as": "kasse", "sms": {"roles": {"test-va": ["admin"]}}}', true);
select ok(app.can(pg_temp.id('org'), 'fees.read') and not app.can(pg_temp.id('org'), 'groups.write'), 'the claim view_as swaps too');

-- somebody who is not an administrator is not believed
select set_config('request.jwt.claims', '{"sub": "00000000-0000-4000-8000-0000000000e2", "role": "authenticated", "sms": {"roles": {"test-va": ["kasse"]}}}', true);
select set_config('request.headers', '{"x-sms-view-as": "leitung"}', true);
select ok(app.can(pg_temp.id('org'), 'fees.read') and not app.can(pg_temp.id('org'), 'groups.write'), 'the header does nothing for others');
select is((public.view_as_info() ->> 'allowed')::boolean, false, 'they may not swap');

-- #230: a Stammesführung (org.admin, no "all") may only look at roles that have no more than it has itself
select set_config('request.jwt.claims', '{"sub": "00000000-0000-4000-8000-0000000000e3", "role": "authenticated", "sms": {"roles": {"test-va": ["stafue"]}}}', true);
select set_config('request.headers', '{}', true);
select is((public.view_as_info() ->> 'allowed')::boolean, true, 'org.admin may swap');
select is((select jsonb_agg(o ->> 'key' order by o ->> 'key') from jsonb_array_elements(public.view_as_info() -> 'options') o), '["leitung", "stafue"]'::jsonb,
  'but is only offered its own role and smaller ones');
select set_config('request.headers', '{"x-sms-view-as": "admin"}', true);
select ok(not app.can(pg_temp.id('org'), 'fees.read') and not app.can(pg_temp.id('org'), 'bank.read'), 'looking as the administrator gives no bank or fee rights');
select is(app.my_roles(pg_temp.id('org')), '{}'::text[], 'the administrator role is not granted');
select set_config('request.headers', '{"x-sms-view-as": "kasse"}', true);
select ok(not app.can(pg_temp.id('org'), 'fees.read'), 'nor the role of the Kasse');
select set_config('request.headers', '{"x-sms-view-as": "leitung"}', true);
select ok(app.can(pg_temp.id('org'), 'groups.write') and not app.can(pg_temp.id('org'), 'org.admin'), 'a smaller role still works');
-- the real administrator still sees every role
select set_config('request.jwt.claims', '{"sub": "00000000-0000-4000-8000-0000000000e1", "role": "authenticated", "sms": {"roles": {"test-va": ["admin"]}}}', true);
select set_config('request.headers', '{"x-sms-view-as": "kasse"}', true);
select ok(app.can(pg_temp.id('org'), 'fees.read'), 'the real administrator can still look as the Kasse');
select set_config('request.headers', '{"x-sms-view-as": "stafue"}', true);
select ok(app.can(pg_temp.id('org'), 'org.admin') and not app.can(pg_temp.id('org'), 'fees.read'), 'and as the Stammesführung');

-- the start of a swap is logged; only a real administrator may write that entry (#230)
select lives_ok($$select public.log_view_as(pg_temp.id('org'), 'kasse')$$, 'a real administrator logs the swap');
select set_config('request.jwt.claims', '{"sub": "00000000-0000-4000-8000-0000000000e2", "role": "authenticated", "sms": {"roles": {"test-va": ["kasse"]}}}', true);
select throws_ok($$select public.log_view_as(pg_temp.id('org'), 'leitung')$$, '42501', null, 'others may not');
reset role;
select is((select count(*)::int from activity_log where organization_id = pg_temp.id('org') and action = 'view_as' and label = 'kasse'), 1, 'one entry, with the role looked at');

select * from finish();
rollback;
