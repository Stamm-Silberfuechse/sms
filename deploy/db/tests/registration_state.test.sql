-- Registration opened and closed by hand (#76): app.registration_open follows the state, only organizers can switch it. Rolled back.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select plan(8);

select app.apply_config('{"slug": "test-regstate", "name": "Stamm RS",
  "roles": [{"key": "termine", "name": "Termine", "permissions": ["registrations.write"]}],
  "calendars": [{"key": "fahrten", "name": "Fahrten"}],
  "groups": [{"name": "Stamm RS", "children": [{"name": "Sippe"}, {"name": "Andere"}]}]}');
create temp table ids (name text primary key, id uuid not null);
grant select on ids to authenticated;
insert into ids select 'org', id from organizations where slug = 'test-regstate';
create function pg_temp.id(n text) returns uuid language sql stable as $$ select id from ids where name = n $$;
insert into ids select 'sippe', id from groups where name = 'Sippe' and organization_id = pg_temp.id('org');
insert into accounts (id) values ('00000000-0000-4000-8000-0000000000f1'), ('00000000-0000-4000-8000-0000000000f2'),
  ('00000000-0000-4000-8000-0000000000f3');
insert into persons (organization_id, first_name, last_name, account_id) values
  (pg_temp.id('org'), 'Lea', 'Leitung', '00000000-0000-4000-8000-0000000000f1'),
  (pg_temp.id('org'), 'Fremd', 'Person', '00000000-0000-4000-8000-0000000000f2');
insert into group_memberships (organization_id, group_id, person_id, function)
  select organization_id, pg_temp.id('sippe'), id, 'leader' from persons where first_name = 'Lea' and organization_id = pg_temp.id('org');
update calendars set registration_enabled = true where organization_id = pg_temp.id('org');
with e as (insert into events (organization_id, calendar_id, title, starts_at, registration, registration_deadline)
  select pg_temp.id('org'), id, 'Lager', now() + interval '30 days', true, now() + interval '10 days'
  from calendars where organization_id = pg_temp.id('org') returning id)
insert into ids select 'event', id from e;
insert into event_groups (organization_id, event_id, group_id) values (pg_temp.id('org'), pg_temp.id('event'), pg_temp.id('sippe'));

select is((select registration_state from events where id = pg_temp.id('event')), 'auto', 'automatic by default');
select ok(app.registration_open(pg_temp.id('event')), 'auto: open before the deadline');
update events set registration_deadline = now() - interval '1 day' where id = pg_temp.id('event');
select ok(not app.registration_open(pg_temp.id('event')), 'auto: closed after the deadline');
update events set registration_state = 'open' where id = pg_temp.id('event');
select ok(app.registration_open(pg_temp.id('event')), 'open: open after the deadline');
update events set registration_state = 'closed', registration_deadline = now() + interval '10 days' where id = pg_temp.id('event');
select ok(not app.registration_open(pg_temp.id('event')), 'closed: closed before the deadline');
update events set registration_state = 'open', starts_at = now() - interval '1 hour' where id = pg_temp.id('event');
select ok(not app.registration_open(pg_temp.id('event')), 'open: not after the start');
update events set registration_state = 'auto', starts_at = now() + interval '30 days' where id = pg_temp.id('event');

-- the setter: a leader of the event's group may, a stranger may not
set local role authenticated;
select set_config('request.jwt.claims', '{"sub": "00000000-0000-4000-8000-0000000000f2", "role": "authenticated", "sms": {"roles": {}}}', true);
select throws_ok(format($$select set_registration_state(%L, 'closed')$$, pg_temp.id('event')), '42501', null, 'a stranger can''t close the registration');
select set_config('request.jwt.claims', '{"sub": "00000000-0000-4000-8000-0000000000f1", "role": "authenticated", "sms": {"roles": {}}}', true);
select set_registration_state(pg_temp.id('event'), 'closed');
reset role;
select is((select registration_state from events where id = pg_temp.id('event')), 'closed', 'a group leader closes the registration');

select * from finish();
rollback;
