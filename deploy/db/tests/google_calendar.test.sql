-- Google Calendar copy (#8): the tables of sms-api are closed to logins; provision keeps a Google calendar linked in the app. Rolled back.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select plan(6);

select app.apply_config('{"slug": "test-gcal", "name": "Stamm G", "groups": [{"name": "Stamm G"}],
  "roles": [{"key": "admin", "name": "Administration", "permissions": ["org.admin"]}],
  "calendars": [{"key": "termine", "name": "Termine"}]}');
create temp table ids (name text primary key, id uuid not null);
grant select on ids to authenticated;
insert into ids select 'org', id from organizations where slug = 'test-gcal';
insert into google_calendar_settings (organization_id, credentials_enc, client_email) values ((select id from ids), 'v2:x', 'sync@p.iam.gserviceaccount.com');
insert into google_calendar_links (event_id, organization_id, google_calendar_id, google_event_id, hash)
  values (gen_random_uuid(), (select id from ids), 'cal@group.calendar.google.com', 'g1', 'h');

set local role authenticated;
select set_config('request.jwt.claims', '{"sub": "00000000-0000-4000-8000-0000000000f1", "role": "authenticated", "sms": {"roles": {"test-gcal": ["admin"]}}}', true);
select lives_ok($$update calendars set google_calendar_id = 'cal@group.calendar.google.com', google_details = false where key = 'termine'$$,
  'the administration links a Google calendar');
select throws_ok($$update calendars set google_calendar_id = 'not an id' where key = 'termine'$$, '23514', null, 'only a calendar id');
select is((select count(*)::int from google_calendar_settings), 0, 'the key is closed even to the administration');
select is((select count(*)::int from google_calendar_links), 0, 'so are the links');
reset role;

select app.apply_config('{"slug": "test-gcal", "name": "Stamm G", "groups": [{"name": "Stamm G"}],
  "roles": [{"key": "admin", "name": "Administration", "permissions": ["org.admin"]}],
  "calendars": [{"key": "termine", "name": "Termine"}]}');
select is((select google_calendar_id from calendars where key = 'termine' and organization_id = (select id from ids)), 'cal@group.calendar.google.com',
  'provision without a Google id keeps the one set in the app');
select is((select google_details from calendars where key = 'termine' and organization_id = (select id from ids)), false, 'and the switch');

select * from finish();
rollback;
