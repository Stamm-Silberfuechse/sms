-- Hooks for everything (#63): the catalog, when the database announces an event and what it says. pg_notify only delivers on commit,
-- so app.hook_announce() is replaced (inside this rolled-back transaction) by a version that records what it would send; the decision
-- itself (app.hook_wanted) and all the triggers are the real ones. Rolled back.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select plan(35);

select app.apply_config('{"slug": "test-hooks-all", "name": "Stamm A",
  "roles": [{"key": "admin", "name": "Admin", "permissions": ["org.admin"]}],
  "groups": [{"name": "Stamm A", "children": [{"name": "Meute"}]}],
  "calendars": [{"key": "fahrten", "name": "Fahrten"}]}');
create temp table ids (name text primary key, id uuid not null);
insert into ids select 'org', id from organizations where slug = 'test-hooks-all';
create function pg_temp.id(n text) returns uuid language sql stable as $$ select id from ids where name = n $$;
insert into ids select 'meute', id from groups where name = 'Meute' and organization_id = pg_temp.id('org');
insert into ids select 'fahrten', id from calendars where key = 'fahrten' and organization_id = pg_temp.id('org');
insert into accounts (id, name) values ('00000000-0000-4000-8000-0000000000a1', 'Lea'), ('00000000-0000-4000-8000-0000000000a2', 'Ole');

create temp table announced (area text, event text, key jsonb, ref uuid, title text, detail text, created_by uuid, always boolean);
create or replace function app.hook_announce(org uuid, area text, event text, key jsonb, ref uuid, title text, detail text default '',
  created_by uuid default null, always boolean default false) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if app.hook_wanted(org, area, event, always) then
    insert into pg_temp.announced values (area, event, key, ref, title, detail, created_by, always);
  end if;
end $$;
create function pg_temp.last(a text, e text) returns pg_temp.announced language sql as $$
  select x from pg_temp.announced x where x.area = a and x.event = e order by ctid desc limit 1 $$;
create function pg_temp.hook(a text, e text) returns void language sql as $$
  insert into public.hooks (organization_id, area, event, to_roles) values (pg_temp.id('org'), a, e, array['admin']) $$;

-- the catalog
select ok((select count(*) from hook_events) >= 40, 'the catalog lists every event');
select is((select count(*)::int from hook_events where check_table is not null and to_regclass('public.' || check_table) is null), 0,
  'every check table exists');
select is((select count(*)::int from hook_events where gate is not null and not gate = any (app.permission_keys())), 0, 'every gate is a permission');
select is((select count(*)::int from hook_events where path <> '' and path not like '/%'), 0, 'links are pages of the app');
select hasnt_column('hooks', 'action', 'the channel is no longer the hook''s business');

-- the decision: a request, no maintenance, and someone listening
select ok(not app.hook_wanted(pg_temp.id('org'), 'mitglieder', 'created', true), 'outside a request (imports, migrations): never');
select set_config('request.jwt.claims', '{"sub": "00000000-0000-4000-8000-0000000000a1", "role": "authenticated"}', true);
select ok(not app.hook_wanted(pg_temp.id('org'), 'mitglieder', 'created', false), 'no hook: nothing');
select ok(app.hook_wanted(pg_temp.id('org'), 'mitglieder', 'created', true), 'standard recipients: always');
select pg_temp.hook('mitglieder', 'created');
select ok(app.hook_wanted(pg_temp.id('org'), 'mitglieder', 'created', false), 'an enabled hook listens');
update hooks set enabled = false where area = 'mitglieder';
select ok(not app.hook_wanted(pg_temp.id('org'), 'mitglieder', 'created', false), 'a disabled one does not');
update hooks set enabled = true where area = 'mitglieder';
select set_config('app.skip_activity', 'on', true);
select ok(not app.hook_wanted(pg_temp.id('org'), 'mitglieder', 'created', true), 'maintenance: never');
select set_config('app.skip_activity', '', true);

-- Mitglieder
select pg_temp.hook('mitglieder', 'updated');
select pg_temp.hook('mitglieder', 'status');
with p as (insert into persons (organization_id, first_name, last_name) values (pg_temp.id('org'), 'Max', 'Muster') returning id)
insert into ids select 'max', id from p;
select is((pg_temp.last('mitglieder', 'created')).title, 'Max M.', 'a new member: first name and initial only');
select is((pg_temp.last('mitglieder', 'created')).key, jsonb_build_object('id', pg_temp.id('max')), 'with the row to check');
update persons set updated_at = now() where id = pg_temp.id('max');
select is((select count(*)::int from announced where area = 'mitglieder' and event = 'updated'), 0, 'touching the row is no change');
update persons set nickname = 'Maxi' where id = pg_temp.id('max');
select is((select count(*)::int from announced where area = 'mitglieder' and event = 'updated'), 1, 'a real change is');
update persons set status = 'paused' where id = pg_temp.id('max');
select is((pg_temp.last('mitglieder', 'status')).detail, 'jetzt pausiert', 'a status change says the new status');
select is((select count(*)::int from announced where area = 'mitglieder' and event = 'updated'), 1, 'and is not also "geändert"');

-- Fundsachen and their owners
select pg_temp.hook('fundsachen', 'created');
select pg_temp.hook('fundsachen', 'owner_reported');
select pg_temp.hook('fundsachen', 'updated');
with f as (insert into fundsachen (organization_id, title) values (pg_temp.id('org'), 'Jacke') returning id) insert into ids select 'jacke', id from f;
select is((pg_temp.last('fundsachen', 'created')).title, 'Jacke', 'a new Fundsache');
insert into persons (organization_id, first_name, last_name, account_id) values (pg_temp.id('org'), 'Lea', 'Leer', '00000000-0000-4000-8000-0000000000a1');
insert into fundsache_claims (organization_id, fundsache_id) values (pg_temp.id('org'), pg_temp.id('jacke'));
select is((pg_temp.last('fundsachen', 'owner_reported')).ref, pg_temp.id('jacke'), 'an owner reports: the link opens the Fundsache');
select is((pg_temp.last('fundsachen', 'owner_reported')).detail, 'Lea Leer', 'and names who reported');
select is((select count(*)::int from announced where area = 'fundsachen' and event = 'updated'), 0, 'the flag on the Fundsache is no change');

-- Termine: single events, only real changes, no series
select pg_temp.hook('termine', 'created');
select pg_temp.hook('termine', 'updated');
with e as (insert into events (organization_id, calendar_id, title, starts_at, all_day) values (pg_temp.id('org'), pg_temp.id('fahrten'), 'Lager', '2027-07-01 08:00+00', true) returning id)
insert into ids select 'lager', id from e;
select is((pg_temp.last('termine', 'created')).detail, '01.07.2027', 'a new event with its date');
update events set show_in_calendar = false where id = pg_temp.id('lager');
select is((select count(*)::int from announced where area = 'termine' and event = 'updated'), 0, 'a switch of no interest is no change');
update events set location = 'Zeltplatz' where id = pg_temp.id('lager');
select is((select count(*)::int from announced where area = 'termine' and event = 'updated'), 1, 'a new place is');
with s as (insert into event_series (organization_id, rule) values (pg_temp.id('org'), '{"freq": "weekly"}') returning id)
insert into events (organization_id, calendar_id, title, starts_at, series_id) select pg_temp.id('org'), pg_temp.id('fahrten'), 'Gruppenstunde', now(), id from s;
select is((select count(*)::int from announced where area = 'termine' and title = 'Gruppenstunde'), 0, 'dates of a series are left out');

-- Anmeldungen
select pg_temp.hook('anmeldungen', 'registered');
select pg_temp.hook('anmeldungen', 'cancelled');
with s as (insert into registration_submissions (organization_id, event_id, contact_name, contact_email, account_id)
  values (pg_temp.id('org'), pg_temp.id('lager'), 'Paula', 'paula@example.org', '00000000-0000-4000-8000-0000000000a2') returning id)
insert into ids select 'sub', id from s;
with r as (insert into event_registrations (organization_id, event_id, submission_id, first_name, last_name)
  values (pg_temp.id('org'), pg_temp.id('lager'), pg_temp.id('sub'), 'Kim', 'Kurz') returning id) insert into ids select 'kim', id from r;
select is((pg_temp.last('anmeldungen', 'registered')).detail, 'Kim K.', 'a registration names the child by first name and initial');
select is((pg_temp.last('anmeldungen', 'registered')).created_by, '00000000-0000-4000-8000-0000000000a2'::uuid, 'the one who registered is the creator');
update event_registrations set status = 'cancelled' where id = pg_temp.id('kim');
select is((pg_temp.last('anmeldungen', 'cancelled')).title, 'Lager', 'a cancellation, with the event');

-- Rundmails: the approvers are always told about a pending mail, other steps only with a hook
with m as (insert into mails (organization_id, sender, subject) values (pg_temp.id('org'), 'Stamm', 'Sommerlager') returning id) insert into ids select 'mail', id from m;
update mails set status = 'pending' where id = pg_temp.id('mail');
select ok((pg_temp.last('rundmails', 'pending')).always, 'a pending mail always goes out (standard recipients)');
select set_config('request.jwt.claims', '{"role": "service_role"}', true);
update mails set status = 'approved' where id = pg_temp.id('mail');
select set_config('request.jwt.claims', '{"sub": "00000000-0000-4000-8000-0000000000a1", "role": "authenticated"}', true);
select is((select count(*)::int from announced where area = 'rundmails' and event = 'approved'), 0, 'approved: only with a hook');

-- Lastschriften: reference, number and sum, never account data
select pg_temp.hook('lastschriften', 'created');
insert into sepa_runs (organization_id, collection_date, reference, seq_type, schema, count, total, xml)
  values (pg_temp.id('org'), '2027-03-01', 'BEITRAG-2027', 'OOFF', 'pain.008.001.02', 2, 12.5, 'enc:v1:0000abcd:PHhtbC8+');
select is((pg_temp.last('lastschriften', 'created')).detail, '2 Lastschriften, 12,50 €, Einzug am 01.03.2027', 'a SEPA file');

-- Gruppen, Feedback
select pg_temp.hook('gruppen', 'joined');
insert into group_memberships (organization_id, group_id, person_id, function) values (pg_temp.id('org'), pg_temp.id('meute'), pg_temp.id('max'), 'member');
select is((pg_temp.last('gruppen', 'joined')).detail, 'Meute', 'a new membership names the group');
select pg_temp.hook('tickets', 'created');
insert into tickets (organization_id, kind, message) values (pg_temp.id('org'), 'fehler', repeat('lang ', 60));
select is(length((pg_temp.last('tickets', 'created')).detail), 140, 'a ticket''s text is shortened');

-- access to the catalog
set local role authenticated;
select is((select count(*)::int from hook_events where area = 'fundsachen'), 6, 'every login reads the catalog');
select throws_ok($$insert into hook_events (area, event, area_label, label, title) values ('x', 'y', 'X', 'y', 'Y')$$, '42501', null, 'nobody writes it');
reset role;

select * from finish();
rollback;
