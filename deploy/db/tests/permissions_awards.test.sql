-- Read/write permissions per area, awards (Halstücher), attendance of events without registration.
-- Rolled back.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select set_config('sms.via_api', 'on', true);  -- writes of encrypted columns as sms-api does them (#12)
select plan(27);

select app.apply_config('{"slug": "test-perm", "name": "Stamm P",
  "roles": [{"key": "gesund", "name": "Gesundheit lesen", "permissions": ["health.read"]},
            {"key": "gruppen", "name": "Gruppen lesen", "permissions": ["groups.read"]},
            {"key": "archiv", "name": "Mails lesen", "permissions": ["mails.read"]},
            {"key": "listen", "name": "Anmeldungen lesen", "permissions": ["registrations.read"]},
            {"key": "halstuch", "name": "Halstücher", "permissions": ["awards.write"]}],
  "awards": [{"key": "orange", "name": "Oranges Halstuch", "color": "orange",
              "stages": [{"key": "jungwolf", "name": "Jungwolf", "badge": "red"}, {"key": "sternwolf", "name": "Sternwolf", "badge": "blue"}]}],
  "groups": [{"name": "Stamm P", "children": [{"name": "Meute"}, {"name": "Sippe"}]}]}');
create temp table ids (name text primary key, id uuid not null);
grant select on ids to authenticated;
insert into ids select 'org', id from organizations where slug = 'test-perm';
create function pg_temp.id(n text) returns uuid language sql stable as $$ select id from ids where name = n $$;
insert into ids select name, id from groups where name in ('Meute', 'Sippe') and organization_id = pg_temp.id('org');
insert into accounts (id) values ('00000000-0000-4000-8000-0000000000d1'), ('00000000-0000-4000-8000-0000000000d2'),
  ('00000000-0000-4000-8000-0000000000d3');
with p as (insert into persons (organization_id, first_name, last_name, account_id) values
  (pg_temp.id('org'), 'Lena', 'Leitung', '00000000-0000-4000-8000-0000000000d1'),
  (pg_temp.id('org'), 'Paul', 'Papa', '00000000-0000-4000-8000-0000000000d2'),
  (pg_temp.id('org'), 'Mo', 'Papa', null),
  (pg_temp.id('org'), 'Andere', 'Person', '00000000-0000-4000-8000-0000000000d3') returning first_name, id)
insert into ids select first_name, id from p;
with h as (insert into households (organization_id, name) values (pg_temp.id('org'), 'Familie Papa') returning id)
insert into household_members (organization_id, household_id, person_id, role)
select pg_temp.id('org'), h.id, x.person, x.role::household_role from h,
  (values (pg_temp.id('Paul'), 'guardian'), (pg_temp.id('Mo'), 'child')) x(person, role);
insert into group_memberships (organization_id, group_id, person_id, function) values
  (pg_temp.id('org'), pg_temp.id('Meute'), pg_temp.id('Lena'), 'leader'),
  (pg_temp.id('org'), pg_temp.id('Meute'), pg_temp.id('Mo'), 'member');
insert into person_details (organization_id, person_id, section, data) values (pg_temp.id('org'), pg_temp.id('Mo'), 'health', '{"diet": "enc:v1:00000000:dmVnYW4="}');
insert into mails (organization_id, sender, subject) values (pg_temp.id('org'), 'x', 'Archivmail');
with e as (insert into events (organization_id, title, starts_at) values (pg_temp.id('org'), 'Meutenstunde', now() - interval '3 days') returning id)
insert into ids select 'event', id from e;
insert into event_groups (organization_id, event_id, group_id) values (pg_temp.id('org'), pg_temp.id('event'), pg_temp.id('Meute'));

-- what a role's permissions amount to
select is(app.expand_permissions(array['health.write', 'mails.approve']), array['health.read', 'health.write', 'mails.approve', 'mails.read'],
  'writing includes reading, approving includes reading mails');
select ok(app.expand_permissions(array['all']) @> array['awards.write', 'bank.read', 'org.admin'] and not ('all' = any (app.expand_permissions(array['all']))),
  'all = every permission');

set local role authenticated;
create function pg_temp.as_role(role text) returns void language sql as $$
  select set_config('request.jwt.claims', format('{"sub": "00000000-0000-4000-8000-0000000000e1", "role": "authenticated", "sms": {"roles": {"test-perm": ["%s"]}}}', role), true) $$;

-- health.read: sees, doesn't change
select pg_temp.as_role('gesund');
select is((select data ->> 'diet' from person_details where person_id = pg_temp.id('Mo')), 'enc:v1:00000000:dmVnYW4=', 'health.read sees health data');
update person_details set data = '{"diet": "enc:v1:00000000:YWxsZXM="}' where person_id = pg_temp.id('Mo');
select is((select data ->> 'diet' from person_details where person_id = pg_temp.id('Mo')), 'enc:v1:00000000:dmVnYW4=', 'but cannot change it');

-- groups.read: all memberships, no changes
select pg_temp.as_role('gruppen');
select is((select count(*)::int from group_memberships where organization_id = pg_temp.id('org')), 2, 'groups.read sees all memberships');
select throws_ok(format($$insert into group_memberships (organization_id, group_id, person_id) values (%L, %L, %L)$$,
  pg_temp.id('org'), pg_temp.id('Sippe'), pg_temp.id('Mo')), '42501', null, 'but cannot change them');

-- mails.read: the archive, read only
select pg_temp.as_role('archiv');
select is((select count(*)::int from mails where organization_id = pg_temp.id('org')), 1, 'mails.read reads the mails');
select throws_ok(format($$insert into mails (organization_id, sender, subject) values (%L, 'x', 'neu')$$, pg_temp.id('org')),
  '42501', null, 'but cannot write one');

-- awards: leaders of the member's group award; family and awards.read see them
select set_config('request.jwt.claims', '{"sub": "00000000-0000-4000-8000-0000000000d1", "role": "authenticated", "sms": {"roles": {}}}', true);
select lives_ok(format($$insert into person_awards (organization_id, person_id, stage, awarded_on, event_id) values (%L, %L, 'jungwolf', current_date - 3, %L)$$,
  pg_temp.id('org'), pg_temp.id('Mo'), pg_temp.id('event')), 'the group leader awards Jungwolf at the event');
select throws_ok(format($$insert into person_awards (organization_id, person_id, stage, awarded_on) values (%L, %L, 'jungwolf', current_date)$$,
  pg_temp.id('org'), pg_temp.id('Mo')), '23505', null, 'a stage only once per person');
select throws_ok(format($$insert into person_awards (organization_id, person_id, stage, awarded_on) values (%L, %L, 'jungwolf', current_date)$$,
  pg_temp.id('org'), pg_temp.id('Andere')), '42501', null, 'but not to someone outside her groups');
select lives_ok(format($$insert into event_attendance (organization_id, event_id, person_id) values (%L, %L, %L)$$,
  pg_temp.id('org'), pg_temp.id('event'), pg_temp.id('Mo')), 'and records who was at the group''s event');

select set_config('request.jwt.claims', '{"sub": "00000000-0000-4000-8000-0000000000d2", "role": "authenticated", "sms": {"roles": {}}}', true);
select results_eq('select stage from person_awards', array['jungwolf'], 'the father sees his child''s Halstuch');
select is((select count(*)::int from event_attendance), 0, 'but not the attendance (only leaders, since 0033)');
select throws_ok(format($$insert into person_awards (organization_id, person_id, stage, awarded_on) values (%L, %L, 'sternwolf', current_date)$$,
  pg_temp.id('org'), pg_temp.id('Mo')), '42501', null, 'but awards nothing himself');
select throws_ok(format($$insert into event_attendance (organization_id, event_id, person_id, attended) values (%L, %L, %L, true)$$,
  pg_temp.id('org'), pg_temp.id('event'), pg_temp.id('Paul')), '42501', null, 'nor records attendance');

select set_config('request.jwt.claims', '{"sub": "00000000-0000-4000-8000-0000000000d3", "role": "authenticated", "sms": {"roles": {}}}', true);
select is((select count(*)::int from person_awards) + (select count(*)::int from event_attendance), 0, 'other members see neither');

select pg_temp.as_role('halstuch');
select lives_ok(format($$insert into person_awards (organization_id, person_id, stage, awarded_on) values (%L, %L, 'sternwolf', current_date)$$,
  pg_temp.id('org'), pg_temp.id('Mo')), 'awards.write awards to anyone');
select is((select count(*)::int from person_awards), 2, 'and sees all awards');

-- registrations.read: lists, no attendance, no changes
select pg_temp.as_role('listen');
select is((select count(*)::int from event_attendance), 0, 'registrations.read alone does not see attendance (attendance.read, since 0033)');
update event_attendance set attended = false;
reset role;
select ok((select attended from event_attendance where organization_id = pg_temp.id('org')), 'but cannot change it');

-- configuration: what the configuration does not list stays (added in the app); renaming works
select lives_ok($$select app.apply_awards((select id from organizations where slug = 'test-perm'),
  '[{"key": "orange", "name": "Orange", "stages": [{"key": "sternwolf", "name": "Sternwolf"}]}]')$$,
  'applying a shorter configuration works');
select lives_ok($$select app.apply_awards((select id from organizations where slug = 'test-perm'),
  '[{"key": "orange", "name": "Orange", "color": "orange", "stages": [{"key": "jungwolf", "name": "Jungwölfling", "badge": "red"}, {"key": "sternwolf", "name": "Sternwolf", "badge": "blue"}]}]')$$,
  'renaming a stage works');
select is((select name from award_stages where key = 'jungwolf' and organization_id = pg_temp.id('org')), 'Jungwölfling', 'with the new name');

-- awards in general: kind and years
select is((select kind from award_tracks where key = 'orange' and organization_id = pg_temp.id('org')), 'halstuch', 'a track is a Halstuch by default');
select lives_ok($$select app.apply_awards((select id from organizations where slug = 'test-perm'),
  '[{"key": "musik", "name": "Musikverein", "kind": "nadel", "color": "pal-gold", "stages": [{"key": "bronze5", "name": "Bronze", "badge": "pal-bronze", "years": 5}]}]')$$,
  'a pin with years can be configured');
select is((select years from award_stages where key = 'bronze5' and organization_id = pg_temp.id('org')), 5::smallint, 'the stage keeps its years');

select * from finish();
rollback;
