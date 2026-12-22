-- Live feed: audience (registered participants, group and subgroup members, their guardians), writers, likes,
-- subscriptions. Rolled back.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select set_config('sms.via_api', 'on', true);  -- writes of encrypted columns as sms-api does them (#12)
select plan(19);

select app.apply_config('{"slug": "test-feed", "name": "Stamm F",
  "roles": [{"key": "fw", "name": "Feed", "permissions": ["feed.write"]}],
  "group_kinds": [{"key": "trupp", "name": "Trupp"}, {"key": "sippe", "name": "Sippe"}],
  "groups": [{"name": "Stamm F", "children": [{"name": "Trupp Wölfe", "kind": "trupp", "children": [{"name": "Sippe Füchse", "kind": "sippe"}]}]}]}');
create temp table ids (name text primary key, id uuid not null);
grant select on ids to authenticated;
insert into ids select 'org', id from organizations where slug = 'test-feed';
create function pg_temp.id(n text) returns uuid language sql stable as $$ select id from ids where name = n $$;
insert into ids select 'trupp', id from groups where name = 'Trupp Wölfe' and organization_id = pg_temp.id('org');
insert into ids select 'sippe', id from groups where name = 'Sippe Füchse' and organization_id = pg_temp.id('org');
insert into accounts (id, name) values ('00000000-0000-4000-8000-0000000000e1', 'Mama Eins'), ('00000000-0000-4000-8000-0000000000e2', 'Papa Zwei'),
  ('00000000-0000-4000-8000-0000000000e3', 'Fremd'), ('00000000-0000-4000-8000-0000000000e4', 'Schreiber'), ('00000000-0000-4000-8000-0000000000e5', 'Mama Drei');
with p as (insert into persons (organization_id, first_name, last_name, account_id) values
  (pg_temp.id('org'), 'Kind', 'Eins', null), (pg_temp.id('org'), 'Mama', 'Eins', '00000000-0000-4000-8000-0000000000e1'),
  (pg_temp.id('org'), 'Kind', 'Zwei', null), (pg_temp.id('org'), 'Papa', 'Zwei', '00000000-0000-4000-8000-0000000000e2'),
  (pg_temp.id('org'), 'Fremd', 'Mitglied', '00000000-0000-4000-8000-0000000000e3'),
  (pg_temp.id('org'), 'Schreiber', 'Leiter', '00000000-0000-4000-8000-0000000000e4'),
  (pg_temp.id('org'), 'Kind', 'Drei', null), (pg_temp.id('org'), 'Mama', 'Drei', '00000000-0000-4000-8000-0000000000e5') returning first_name || ' ' || last_name as n, id)
insert into ids select n, id from p;
with h as (insert into households (organization_id, name) select pg_temp.id('org'), n from unnest(array['H1', 'H2', 'H3']) n returning name, id)
insert into ids select name, id from h;
insert into household_members (organization_id, household_id, person_id, role) values
  (pg_temp.id('org'), pg_temp.id('H1'), pg_temp.id('Kind Eins'), 'child'), (pg_temp.id('org'), pg_temp.id('H1'), pg_temp.id('Mama Eins'), 'guardian'),
  (pg_temp.id('org'), pg_temp.id('H2'), pg_temp.id('Kind Zwei'), 'child'), (pg_temp.id('org'), pg_temp.id('H2'), pg_temp.id('Papa Zwei'), 'guardian'),
  (pg_temp.id('org'), pg_temp.id('H3'), pg_temp.id('Kind Drei'), 'child'), (pg_temp.id('org'), pg_temp.id('H3'), pg_temp.id('Mama Drei'), 'guardian');
-- Kind Zwei is in a subgroup of the event's group
insert into group_memberships (organization_id, group_id, person_id, function) values (pg_temp.id('org'), pg_temp.id('sippe'), pg_temp.id('Kind Zwei'), 'member');
with e as (insert into events (organization_id, title, starts_at) values (pg_temp.id('org'), 'Großfahrt', now()) returning id)
insert into ids select 'event', id from e;
insert into event_groups (organization_id, event_id, group_id) values (pg_temp.id('org'), pg_temp.id('event'), pg_temp.id('trupp'));
with s as (insert into registration_submissions (organization_id, event_id, contact_name, contact_email) values (pg_temp.id('org'), pg_temp.id('event'), 'Mama', 'm@x') returning id)
insert into ids select 'sub', id from s;
insert into event_registrations (organization_id, event_id, submission_id, person_id, first_name, last_name, status)
values (pg_temp.id('org'), pg_temp.id('event'), pg_temp.id('sub'), pg_temp.id('Kind Eins'), 'Kind', 'Eins', 'registered');

create function pg_temp.post() returns uuid language sql stable as $$ select current_setting('t.post')::uuid $$;

-- switching the feed on subscribes the families
update events set feed_enabled = true where id = pg_temp.id('event');
select is((select count(*)::int from feed_subscriptions where event_id = pg_temp.id('event')), 2, 'enabling the feed subscribes the registered child''s guardian and the group member''s guardian');
insert into event_registrations (organization_id, event_id, submission_id, person_id, first_name, last_name, status)
values (pg_temp.id('org'), pg_temp.id('event'), pg_temp.id('sub'), pg_temp.id('Kind Drei'), 'Kind', 'Drei', 'registered');
select is((select count(*)::int from feed_subscriptions where event_id = pg_temp.id('event')), 3, 'a new registration subscribes its family while the feed is on');

set local role authenticated;
-- writer
select set_config('request.jwt.claims', '{"sub": "00000000-0000-4000-8000-0000000000e4", "role": "authenticated", "sms": {"roles": {"test-feed": ["fw"]}}}', true);
select lives_ok(format($$insert into event_posts (organization_id, event_id, body) values (%L, %L, 'Angekommen!')$$, pg_temp.id('org'), pg_temp.id('event')), 'a writer posts');
select is((select count(*)::int from event_posts), 1, 'and reads');
select is((select author_name from event_posts), 'Schreiber L.', 'the post carries the author''s name for readers who can''t read the person');
select set_config('t.post', (select id::text from event_posts), true);

-- participants and families
select set_config('request.jwt.claims', '{"sub": "00000000-0000-4000-8000-0000000000e1", "role": "authenticated", "sms": {"roles": {}}}', true);
select is((select count(*)::int from event_posts), 1, 'the guardian of a registered child reads the feed');
select is((select count(*)::int from my_feeds()), 1, 'and sees the event in my_feeds()');
select throws_ok(format($$insert into event_posts (organization_id, event_id, body) values (%L, %L, 'x')$$, pg_temp.id('org'), pg_temp.id('event')), '42501', null, 'a parent cannot post');
select lives_ok(format($$insert into post_likes (organization_id, post_id) values (%L, %L)$$, pg_temp.id('org'), pg_temp.post()), 'a reader likes');
select throws_ok(format($$insert into post_likes (organization_id, post_id) values (%L, %L)$$, pg_temp.id('org'), pg_temp.post()), '23505', null, 'once per account');
select is((select like_count from event_posts), 1, 'the count follows');
select is((select count(*)::int from post_likers(pg_temp.post())), 0, 'likers stay private for readers');

select set_config('request.jwt.claims', '{"sub": "00000000-0000-4000-8000-0000000000e2", "role": "authenticated", "sms": {"roles": {}}}', true);
select is((select count(*)::int from event_posts), 1, 'the guardian of a subgroup member reads it too');
select set_config('request.jwt.claims', '{"sub": "00000000-0000-4000-8000-0000000000e3", "role": "authenticated", "sms": {"roles": {}}}', true);
select is((select count(*)::int from event_posts) + (select count(*)::int from my_feeds()), 0, 'an unrelated member sees neither posts nor the feed');
select throws_ok(format($$insert into post_likes (organization_id, post_id) values (%L, %L)$$, pg_temp.id('org'), pg_temp.post()), '42501', null, 'and cannot like');

select set_config('request.jwt.claims', '{"sub": "00000000-0000-4000-8000-0000000000e4", "role": "authenticated", "sms": {"roles": {"test-feed": ["fw"]}}}', true);
select is((select count(*)::int from post_likers(pg_temp.post())), 1, 'writers see who liked');
select is((select count(*)::int from post_likes), 0, 'but not through the table');

reset role;
update events set feed_enabled = false where id = pg_temp.id('event');
set local role authenticated;
select set_config('request.jwt.claims', '{"sub": "00000000-0000-4000-8000-0000000000e1", "role": "authenticated", "sms": {"roles": {}}}', true);
select is((select count(*)::int from event_posts), 0, 'with the feed off the families read nothing');
select set_config('request.jwt.claims', '{"sub": "00000000-0000-4000-8000-0000000000e4", "role": "authenticated", "sms": {"roles": {"test-feed": ["fw"]}}}', true);
select throws_ok(format($$insert into event_posts (organization_id, event_id, body) values (%L, %L, 'x')$$, pg_temp.id('org'), pg_temp.id('event')), '42501', null, 'and nobody posts');

select * from finish();
rollback;
