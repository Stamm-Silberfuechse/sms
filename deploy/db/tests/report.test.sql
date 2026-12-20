-- Fahrtenbericht: who may write it. Rolled back.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select plan(7);

select app.apply_config('{"slug": "test-report", "name": "Stamm R",
  "roles": [{"key": "ev", "name": "Termine", "permissions": ["events.write"]}],
  "group_kinds": [{"key": "sippe", "name": "Sippe"}],
  "groups": [{"name": "Stamm R", "children": [{"name": "Sippe Falken", "kind": "sippe"}, {"name": "Sippe Wölfe", "kind": "sippe"}]}]}');
create temp table ids (name text primary key, id uuid not null);
grant select on ids to authenticated;
insert into ids select 'org', id from organizations where slug = 'test-report';
insert into ids select 'falken', id from groups where name = 'Sippe Falken';
create function pg_temp.id(n text) returns uuid language sql stable as $$ select id from ids where name = n $$;
insert into accounts (id) values ('00000000-0000-4000-8000-0000000000b1'), ('00000000-0000-4000-8000-0000000000b2'), ('00000000-0000-4000-8000-0000000000b3');
with p as (insert into persons (organization_id, first_name, last_name, account_id) values
  (pg_temp.id('org'), 'Lea', 'Leiterin', '00000000-0000-4000-8000-0000000000b1'),
  (pg_temp.id('org'), 'Mama', 'Müller', '00000000-0000-4000-8000-0000000000b2'),
  (pg_temp.id('org'), 'Lena', 'Andere', '00000000-0000-4000-8000-0000000000b3') returning first_name, id)
insert into ids select first_name, id from p;
insert into group_memberships (organization_id, group_id, person_id, function) values
  (pg_temp.id('org'), pg_temp.id('falken'), pg_temp.id('Lea'), 'leader'),
  (pg_temp.id('org'), (select id from groups where name = 'Sippe Wölfe'), pg_temp.id('Lena'), 'leader');
with e as (insert into events (organization_id, title, starts_at) values (pg_temp.id('org'), 'Lager', now() - interval '1 day') returning id)
insert into ids select 'event', id from e;
insert into event_groups (organization_id, event_id, group_id) values (pg_temp.id('org'), pg_temp.id('event'), pg_temp.id('falken'));

set local role authenticated;
select set_config('request.jwt.claims', '{"sub": "00000000-0000-4000-8000-0000000000b2", "role": "authenticated", "sms": {"roles": {}}}', true);
select throws_ok(format($$select save_event_report(%L, '<p>Hallo</p>', null, 'Mama', false)$$, pg_temp.id('event')), '42501', null, 'a parent cannot write the report');
select set_config('request.jwt.claims', '{"sub": "00000000-0000-4000-8000-0000000000b3", "role": "authenticated", "sms": {"roles": {}}}', true);
select throws_ok(format($$select save_event_report(%L, '<p>Hallo</p>', null, 'Lena', false)$$, pg_temp.id('event')), '42501', null, 'nor the leader of another group');

select set_config('request.jwt.claims', '{"sub": "00000000-0000-4000-8000-0000000000b1", "role": "authenticated", "sms": {"roles": {}}}', true);
select lives_ok(format($$select save_event_report(%L, '<p>Schön war es</p>', %L, '', true)$$, pg_temp.id('event'), pg_temp.id('Lea')), 'the leader of the event''s group writes it');
select is((select report_html from events where id = pg_temp.id('event')), '<p>Schön war es</p>', 'which is stored');
select ok((select report_public and report_updated_at is not null from events where id = pg_temp.id('event')), 'public flag and time are set');
update events set title = 'Anders' where id = pg_temp.id('event');
select is((select title from events where id = pg_temp.id('event')), 'Lager', 'but the leader cannot change the event itself');

select set_config('request.jwt.claims', '{"sub": "00000000-0000-4000-8000-0000000000b3", "role": "authenticated", "sms": {"roles": {"test-report": ["ev"]}}}', true);
select lives_ok(format($$select save_event_report(%L, '<p>Neu</p>', null, 'Redaktion', false)$$, pg_temp.id('event')), 'events.write writes it too');

select * from finish();
rollback;
