-- Website-API (#275): only names with consent, in the chosen form; only visible groups, calendars on the website; tokens. Rolled back.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select plan(20);

select app.apply_config('{"slug": "test-web", "name": "Stamm W", "short_name": "W",
  "roles": [{"key": "admin", "name": "Admin", "permissions": ["org.admin"]}, {"key": "leitung", "name": "Leitung", "permissions": ["groups.write"]}]}');
create temp table ids (name text primary key, id uuid not null);
grant select on ids to authenticated;
insert into ids select 'org', id from organizations where slug = 'test-web';
create function pg_temp.id(n text) returns uuid language sql stable as $$ select id from ids where name = n $$;
grant execute on function pg_temp.id(text) to authenticated;
insert into accounts (id) values ('00000000-0000-4000-8000-0000000000e1'), ('00000000-0000-4000-8000-0000000000e2');

with g as (insert into groups (organization_id, name, sort) values (pg_temp.id('org'), 'Trupp', 1) returning id) insert into ids select 'trupp', id from g;
with g as (insert into groups (organization_id, name, sort) values (pg_temp.id('org'), 'Geheim', 2) returning id) insert into ids select 'geheim', id from g;
with g as (insert into groups (organization_id, name, sort) values (pg_temp.id('org'), 'Rover', 3) returning id) insert into ids select 'rover', id from g;
with p as (insert into persons (organization_id, first_name, last_name, nickname, account_id, birthday, email)
  values (pg_temp.id('org'), 'Marc', 'Muster', 'Balu', '00000000-0000-4000-8000-0000000000e1', '1990-01-01', 'marc@example.org') returning id) insert into ids select 'marc', id from p;
with p as (insert into persons (organization_id, first_name, last_name) values (pg_temp.id('org'), 'Bella', 'Beispiel') returning id) insert into ids select 'bella', id from p;
with p as (insert into persons (organization_id, first_name, last_name) values (pg_temp.id('org'), 'Ohne', 'Zustimmung') returning id) insert into ids select 'ohne', id from p;
with p as (insert into persons (organization_id, first_name, last_name) values (pg_temp.id('org'), 'Rita', 'Rover') returning id) insert into ids select 'rita', id from p;
insert into group_memberships (organization_id, group_id, person_id, function) values
  (pg_temp.id('org'), pg_temp.id('trupp'), pg_temp.id('marc'), 'leader'),
  (pg_temp.id('org'), pg_temp.id('trupp'), pg_temp.id('ohne'), 'leader'),
  (pg_temp.id('org'), pg_temp.id('trupp'), pg_temp.id('bella'), 'member'),
  (pg_temp.id('org'), pg_temp.id('geheim'), pg_temp.id('bella'), 'leader'),
  (pg_temp.id('org'), pg_temp.id('rover'), pg_temp.id('rita'), 'member');
insert into org_positions (organization_id, person_id, title, sort) values
  (pg_temp.id('org'), pg_temp.id('marc'), 'Stammesführung', 1), (pg_temp.id('org'), pg_temp.id('ohne'), 'Stammesführung', 1),
  (pg_temp.id('org'), pg_temp.id('bella'), 'Kasse', 2);
insert into person_website (organization_id, person_id, consent, name_format) values
  (pg_temp.id('org'), pg_temp.id('marc'), true, 'first_nickname'), (pg_temp.id('org'), pg_temp.id('bella'), true, 'full'),
  (pg_temp.id('org'), pg_temp.id('rita'), true, 'first'), (pg_temp.id('org'), pg_temp.id('ohne'), false, 'full');
insert into group_website (organization_id, group_id, visible, meeting) values (pg_temp.id('org'), pg_temp.id('trupp'), true, 'Montag, 17:00');
insert into group_website (organization_id, group_id, visible, show_members, former) values (pg_temp.id('org'), pg_temp.id('rover'), true, true, true);

create temp table data as select app.website_data(pg_temp.id('org')) as d;
select is((select d -> 'organization' ->> 'name' from data), 'Stamm W', 'the organization');
select is((select jsonb_agg(g ->> 'name') from data, jsonb_array_elements(d -> 'groups') g), '["Trupp", "Rover"]'::jsonb, 'only groups shown on the website');
select is((select g -> 'leaders' from data, jsonb_array_elements(d -> 'groups') g where g ->> 'name' = 'Trupp'), '["Marc (Balu)"]'::jsonb,
  'leaders only with consent, in the chosen form');
select is((select g -> 'members' from data, jsonb_array_elements(d -> 'groups') g where g ->> 'name' = 'Trupp'), '[]'::jsonb, 'no members unless the group lists them');
select is((select g -> 'members' from data, jsonb_array_elements(d -> 'groups') g where g ->> 'name' = 'Rover'), '["Rita"]'::jsonb, 'members where the group lists them');
select is((select (g ->> 'former')::boolean from data, jsonb_array_elements(d -> 'groups') g where g ->> 'name' = 'Rover'), true, 'former groups say so');
select is((select p -> 'names' from data, jsonb_array_elements(d -> 'positions') p where p ->> 'title' = 'Stammesführung'), '["Marc (Balu)"]'::jsonb,
  'an office lists only those with consent');
select is((select p -> 'names' from data, jsonb_array_elements(d -> 'positions') p where p ->> 'title' = 'Kasse'), '["Bella Beispiel"]'::jsonb, 'the full name when chosen');
select ok((select d::text not like '%1990%' and d::text not like '%example.org%' and d::text not like '%Zustimmung%' from data),
  'no birthdays, addresses or names without consent');

-- events: only calendars on the website, only title/time/calendar/groups
insert into calendars (organization_id, key, name, on_website) values (pg_temp.id('org'), 'web', 'Termine', true), (pg_temp.id('org'), 'intern', 'Intern', false);
insert into events (organization_id, calendar_id, title, description, location, starts_at) values
  (pg_temp.id('org'), (select id from calendars where key = 'web' and organization_id = pg_temp.id('org')), 'Weihnachtsfeier', 'geheim', 'Bei Müllers, Hauptstr. 1', now() + interval '10 days'),
  (pg_temp.id('org'), (select id from calendars where key = 'intern' and organization_id = pg_temp.id('org')), 'Leitersitzung', '', '', now() + interval '10 days');
select is((select jsonb_agg(e ->> 'title') from jsonb_array_elements(app.website_events(pg_temp.id('org'), now(), now() + interval '1 year')) e),
  '["Weihnachtsfeier"]'::jsonb, 'only events of calendars on the website');
select ok((select app.website_events(pg_temp.id('org'), now(), now() + interval '1 year')::text not like '%Hauptstr%'
  and app.website_events(pg_temp.id('org'), now(), now() + interval '1 year')::text not like '%geheim%'), 'without place and description');

-- tokens
set local role authenticated;
select set_config('request.jwt.claims', '{"sub": "00000000-0000-4000-8000-0000000000e2", "role": "authenticated", "sms": {"roles": {"test-web": ["leitung"]}}}', true);
select throws_ok($$select public.create_api_token(pg_temp.id('org'), 'Website')$$, '42501', null, 'only Administration creates tokens');
select throws_ok($$select app.website_data(pg_temp.id('org'))$$, '42501', null, 'logged-in users can not call the export');
select lives_ok($$insert into group_website (organization_id, group_id, visible) values (pg_temp.id('org'), pg_temp.id('geheim'), false)$$,
  'who edits groups edits their website data');
select throws_ok($$insert into person_website (organization_id, person_id, consent) values (pg_temp.id('org'), pg_temp.id('bella'), true)
  on conflict (person_id) do update set consent = true$$, '42501', null, 'but nobody consents for somebody else');

select set_config('request.jwt.claims', '{"sub": "00000000-0000-4000-8000-0000000000e1", "role": "authenticated", "sms": {"roles": {"test-web": ["admin"]}}}', true);
create temp table tok as select public.create_api_token(pg_temp.id('org'), 'Hugo') as t;
select ok((select t like 'smsw\_%' and length(t) = 69 from tok), 'a token is handed out once');
select is((select count(*)::int from api_tokens where token_hash = encode(digest((select t from tok), 'sha256'), 'hex')), 1, 'stored only as its hash');
select is((select count(*)::int from api_tokens where token_hash = (select t from tok)), 0, 'never in clear text');
update person_website set consent = false where person_id = pg_temp.id('marc');
select is((select consent from person_website where person_id = pg_temp.id('marc')), false, 'a person withdraws its own consent');
select public.revoke_api_token((select id from api_tokens where name = 'Hugo'));
select isnt((select revoked_at from api_tokens where name = 'Hugo'), null, 'a token is revoked');

select * from finish();
rollback;
