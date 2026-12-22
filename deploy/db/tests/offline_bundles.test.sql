-- Fahrtenmappe (#284): only the direct leaders of the event's groups, only from the day before to the day after, only the
-- participants with what an emergency needs (no address, no e-mail, no bank data); every download is noted and can be revoked.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select set_config('sms.via_api', 'on', true);  -- writes of encrypted columns as sms-api does them (#12)
select plan(19);

select app.apply_config('{"slug": "test-off", "name": "Stamm O", "short_name": "O",
  "roles": [{"key": "admin", "name": "Admin", "permissions": ["all"]}]}');
create temp table ids (name text primary key, id uuid not null);
grant select on ids to authenticated;
insert into ids select 'org', id from organizations where slug = 'test-off';
create function pg_temp.id(n text) returns uuid language sql stable as $$ select id from ids where name = n $$;
grant execute on function pg_temp.id(text) to authenticated;
insert into accounts (id) values ('00000000-0000-4000-8000-0000000000f1'), ('00000000-0000-4000-8000-0000000000f2'),
  ('00000000-0000-4000-8000-0000000000f3');

with g as (insert into groups (organization_id, name) values (pg_temp.id('org'), 'Stamm') returning id) insert into ids select 'stamm', id from g;
with g as (insert into groups (organization_id, name, parent_id) values (pg_temp.id('org'), 'Trupp', pg_temp.id('stamm')) returning id)
  insert into ids select 'trupp', id from g;
with g as (insert into groups (organization_id, name, parent_id) values (pg_temp.id('org'), 'Sippe', pg_temp.id('trupp')) returning id)
  insert into ids select 'sippe', id from g;
with g as (insert into groups (organization_id, name) values (pg_temp.id('org'), 'Andere') returning id) insert into ids select 'andere', id from g;
-- Lea leads the Trupp (direct), Otto leads the Stamm above it, Admin has every right but leads nothing
with p as (insert into persons (organization_id, first_name, last_name, account_id) values
  (pg_temp.id('org'), 'Lea', 'Leitung', '00000000-0000-4000-8000-0000000000f1') returning id) insert into ids select 'lea', id from p;
with p as (insert into persons (organization_id, first_name, last_name, account_id) values
  (pg_temp.id('org'), 'Otto', 'Oben', '00000000-0000-4000-8000-0000000000f2') returning id) insert into ids select 'otto', id from p;
with p as (insert into persons (organization_id, first_name, last_name, account_id) values
  (pg_temp.id('org'), 'Ada', 'Admin', '00000000-0000-4000-8000-0000000000f3') returning id) insert into ids select 'ada', id from p;
with p as (insert into persons (organization_id, first_name, last_name, nickname, birthday, email, mobile) values
  (pg_temp.id('org'), 'Kim', 'Kind', 'Kiwi', '2015-03-04', 'kim@example.org', '') returning id) insert into ids select 'kim', id from p;
with p as (insert into persons (organization_id, first_name, last_name, mobile) values (pg_temp.id('org'), 'Mia', 'Mama', '0170 111') returning id)
  insert into ids select 'mia', id from p;
with p as (insert into persons (organization_id, first_name, last_name) values (pg_temp.id('org'), 'Fritz', 'Fremd') returning id)
  insert into ids select 'fritz', id from p;
with p as (insert into persons (organization_id, first_name, last_name, status, member_until) values (pg_temp.id('org'), 'Ehe', 'Malig', 'former', current_date) returning id)
  insert into ids select 'former', id from p;
with h as (insert into households (organization_id, name, street, city) values (pg_temp.id('org'), 'Familie Kind', 'Geheimweg 7', 'Irgendwo') returning id)
  insert into ids select 'home', id from h;
insert into household_members (organization_id, household_id, person_id, role) values
  (pg_temp.id('org'), pg_temp.id('home'), pg_temp.id('mia'), 'guardian'), (pg_temp.id('org'), pg_temp.id('home'), pg_temp.id('kim'), 'child');
insert into group_memberships (organization_id, group_id, person_id, function) values
  (pg_temp.id('org'), pg_temp.id('trupp'), pg_temp.id('lea'), 'leader'),
  (pg_temp.id('org'), pg_temp.id('stamm'), pg_temp.id('otto'), 'leader'),
  (pg_temp.id('org'), pg_temp.id('sippe'), pg_temp.id('kim'), 'member'),
  (pg_temp.id('org'), pg_temp.id('sippe'), pg_temp.id('former'), 'member'),
  (pg_temp.id('org'), pg_temp.id('andere'), pg_temp.id('fritz'), 'member');
insert into emergency_contacts (organization_id, person_id, name, relation, phone) values (pg_temp.id('org'), pg_temp.id('kim'), 'Oma', 'Großmutter', '0170 222');
insert into person_details (organization_id, person_id, section, data) values
  (pg_temp.id('org'), pg_temp.id('kim'), 'health', '{"allergies": "enc:v1:0000abcd:QUJD"}'),
  (pg_temp.id('org'), pg_temp.id('kim'), 'bank', '{"iban": "enc:v1:0000abcd:SUJBTg=="}');

with e as (insert into events (organization_id, title, starts_at, ends_at, location) values
  (pg_temp.id('org'), 'Lager', now() + interval '10 hours', now() + interval '3 days', 'Zeltplatz') returning id) insert into ids select 'lager', id from e;
with e as (insert into events (organization_id, title, starts_at) values (pg_temp.id('org'), 'Später', now() + interval '20 days') returning id)
  insert into ids select 'later', id from e;
insert into event_groups (organization_id, event_id, group_id) values
  (pg_temp.id('org'), pg_temp.id('lager'), pg_temp.id('trupp')), (pg_temp.id('org'), pg_temp.id('later'), pg_temp.id('trupp'));
-- Fritz came as a guest
insert into event_attendance (organization_id, event_id, person_id, attended) values (pg_temp.id('org'), pg_temp.id('lager'), pg_temp.id('fritz'), true);

set local role authenticated;
select set_config('request.jwt.claims', '{"sub": "00000000-0000-4000-8000-0000000000f2", "role": "authenticated"}', true);
select is((public.offline_allowed(pg_temp.id('lager')) ->> 'allowed')::boolean, false, 'leading a group above is not enough');
select throws_ok($$select app.offline_bundle(pg_temp.id('lager'), 'x')$$, '42501', null, 'so no bundle for Otto');
select set_config('request.jwt.claims', '{"sub": "00000000-0000-4000-8000-0000000000f3", "role": "authenticated", "sms": {"roles": {"test-off": ["admin"]}}}', true);
select throws_ok($$select app.offline_bundle(pg_temp.id('lager'), 'x')$$, '42501', null, 'nor for a role with every right');

select set_config('request.jwt.claims', '{"sub": "00000000-0000-4000-8000-0000000000f1", "role": "authenticated"}', true);
select is((public.offline_allowed(pg_temp.id('lager')) ->> 'allowed')::boolean, true, 'the direct leader may');
select is((public.offline_allowed(pg_temp.id('later')) ->> 'open')::boolean, false, 'not yet three weeks before');
select throws_ok($$select app.offline_bundle(pg_temp.id('later'), 'x')$$, 'P0001', null, 'outside the window: no bundle');
select is((public.offline_allowed(pg_temp.id('lager')) ->> 'valid_until')::timestamptz,
  (((now() + interval '3 days') at time zone 'Europe/Berlin')::date + 2)::timestamp at time zone 'Europe/Berlin', 'valid to the end of the day after');

create temp table b as select app.offline_bundle(pg_temp.id('lager'), 'Pixel 8 · Chrome') as d;
grant select on b to authenticated;
select is((select jsonb_agg(p ->> 'first_name' order by p ->> 'first_name') from b, jsonb_array_elements(d -> 'participants') p),
  '["Fritz", "Kim", "Lea"]'::jsonb, 'members of the groups with subgroups and guests, no former members');
select is((select (p ->> 'guest')::boolean from b, jsonb_array_elements(d -> 'participants') p where p ->> 'first_name' = 'Fritz'), true, 'a guest says so');
select is((select p -> 'guardians' from b, jsonb_array_elements(d -> 'participants') p where p ->> 'first_name' = 'Kim'),
  '[{"name": "Mia Mama", "phone": "0170 111"}]'::jsonb, 'guardians with their phone');
select is((select p -> 'emergency_contacts' -> 0 ->> 'phone' from b, jsonb_array_elements(d -> 'participants') p where p ->> 'first_name' = 'Kim'),
  '0170 222', 'emergency contacts');
select is((select p -> 'health' ->> 'allergies' from b, jsonb_array_elements(d -> 'participants') p where p ->> 'first_name' = 'Kim'),
  'enc:v1:0000abcd:QUJD', 'the health section, still sealed (sms-api opens it)');
select ok((select d::text not like '%Geheimweg%' and d::text not like '%example.org%' and d::text not like '%SUJBTg%' from b),
  'no address, no e-mail, no bank data');
select is((select count(*)::int from offline_bundles where account_id = '00000000-0000-4000-8000-0000000000f1'), 1, 'the download is noted');
select is((select device from offline_bundles where id = (select (d ->> 'id')::uuid from b)), 'Pixel 8 · Chrome', 'with the device');

select is(public.offline_bundles_valid(array[(select (d ->> 'id')::uuid from b)]), array[(select (d ->> 'id')::uuid from b)], 'it counts');
update offline_bundles set revoked_at = now() where id = (select (d ->> 'id')::uuid from b);
select is(public.offline_bundles_valid(array[(select (d ->> 'id')::uuid from b)]), '{}'::uuid[], 'revoked, it no longer counts');
select throws_ok($$update offline_bundles set valid_until = now() + interval '1 year'$$, '42501', null, 'only revoking, nothing else');

select set_config('request.jwt.claims', '{"sub": "00000000-0000-4000-8000-0000000000f2", "role": "authenticated"}', true);
select is((select count(*)::int from offline_bundles), 0, 'nobody sees the downloads of others');

select * from finish();
rollback;
