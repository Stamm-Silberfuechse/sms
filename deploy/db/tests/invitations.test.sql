-- Invitations link a new login to its member record on the first sign-in. Rolled back.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select plan(7);

select app.apply_config('{"slug": "test-inv", "name": "Stamm I", "roles": [{"key": "mv", "name": "MV", "permissions": ["persons.write"]}]}');
create temp table ids (name text primary key, id uuid not null);
grant select on ids to authenticated;
insert into ids select 'org', id from organizations where slug = 'test-inv';
create function pg_temp.id(n text) returns uuid language sql stable as $$ select id from ids where name = n $$;
with p as (insert into persons (organization_id, first_name, last_name) values
  (pg_temp.id('org'), 'Kim', 'Neu'), (pg_temp.id('org'), 'Ole', 'Alt') returning first_name, id)
insert into ids select first_name, id from p;
insert into login_invitations (id, organization_id, person_id, email, authentik_invitation, link, expires_at) values
  ('00000000-0000-4000-8000-0000000000a1', pg_temp.id('org'), pg_temp.id('Kim'), 'Kim@Example.org', gen_random_uuid(), 'https://x', now() + interval '1 day'),
  ('00000000-0000-4000-8000-0000000000a2', pg_temp.id('org'), pg_temp.id('Ole'), 'ole@example.org', gen_random_uuid(), 'https://x', now() - interval '1 day');

set local role authenticated;
select set_config('request.jwt.claims', '{"sub": "00000000-0000-4000-8000-0000000000c1", "role": "authenticated", "email": "kim@example.org", "sms": {"roles": {}}}', true);
select is((select count(*)::int from login_invitations), 0, 'members don''t see invitations');
select lives_ok('select public.sync_my_account()', 'first sign-in with the invited address, but without the invitation');
select is((select count(*)::int from persons), 0, 'the same address alone links nothing (#228)');
select set_config('request.jwt.claims', '{"sub": "00000000-0000-4000-8000-0000000000c1", "role": "authenticated", "email": "other@example.org", "sms_inv": "00000000-0000-4000-8000-0000000000A1", "sms": {"roles": {}}}', true);
select public.sync_my_account();
select results_eq('select first_name from persons', array['Kim'], 'the login that redeemed the invitation is linked, whatever its address');
select set_config('request.jwt.claims', '{"sub": "00000000-0000-4000-8000-0000000000c2", "role": "authenticated", "email": "ole@example.org", "sms_inv": "00000000-0000-4000-8000-0000000000a2", "sms": {"roles": {}}}', true);
select public.sync_my_account();
select is((select count(*)::int from persons), 0, 'expired invitations link nothing');
select set_config('request.jwt.claims', '{"sub": "00000000-0000-4000-8000-0000000000c3", "role": "authenticated", "email": "mv@example.org", "sms": {"roles": {"test-inv": ["mv"]}}}', true);
select is((select count(*)::int from login_invitations where accepted_at is not null), 1, 'member administrators see invitations and their state');
select throws_ok($$insert into login_invitations (organization_id, person_id, email, authentik_invitation, link, expires_at)
  values (pg_temp.id('org'), pg_temp.id('Ole'), 'x@example.org', gen_random_uuid(), 'x', now())$$, '42501', null,
  'only the service writes invitations');

select * from finish();
rollback;
