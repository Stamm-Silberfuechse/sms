-- Event covers: the paths follow the photo, the public rule follows review and consent, and only
-- events.write sets a cover. Rolled back.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select plan(11);

select app.apply_config('{"slug": "test-cover", "name": "Stamm C",
  "roles": [{"key": "ev", "name": "Termine", "permissions": ["events.write"]},
            {"key": "fr", "name": "Nur lesen", "permissions": ["persons.read"]}]}');
create temp table ids (name text primary key, id uuid not null);
grant select on ids to authenticated;
insert into ids select 'org', id from organizations where slug = 'test-cover';
create function pg_temp.id(n text) returns uuid language sql stable as $$ select id from ids where name = n $$;
with p as (insert into persons (organization_id, first_name, last_name, photo_consent) values
  (pg_temp.id('org'), 'Mit', 'Erlaubnis', true), (pg_temp.id('org'), 'Ohne', 'Erlaubnis', false) returning first_name, id)
insert into ids select first_name, id from p;
with e as (insert into events (organization_id, title, starts_at) values (pg_temp.id('org'), 'Lager', now()) returning id)
insert into ids select 'event', id from e;
with g as (insert into galleries (organization_id, title, event_id) values (pg_temp.id('org'), 'Lager', pg_temp.id('event')) returning id)
insert into ids select 'gallery', id from g;
with p as (insert into gallery_photos (organization_id, gallery_id, path, thumbnail_path)
  select pg_temp.id('org'), pg_temp.id('gallery'), n || '.jpg', n || '-t.jpg' from unnest(array['a', 'b']) n returning path, id)
insert into ids select path, id from p;

update events set cover_photo_id = pg_temp.id('a.jpg') where id = pg_temp.id('event');
select is((select cover_path || '|' || cover_thumb_path from events where id = pg_temp.id('event')), 'a.jpg|a-t.jpg', 'the cover copies the photo paths');
update events set cover_photo_id = pg_temp.id('b.jpg') where id = pg_temp.id('event');
select is((select cover_path from events where id = pg_temp.id('event')), 'b.jpg', 'another photo replaces them');

select ok(not app.cover_is_public(pg_temp.id('event')), 'an unreviewed cover is not public');
update gallery_photos set review = 'approved' where id = pg_temp.id('b.jpg');
select ok(not app.cover_is_public(pg_temp.id('event')), 'a reviewed one that nobody finished tagging is not public');
update gallery_photos set faces_checked = true where id = pg_temp.id('b.jpg');
select app.refresh_faces_status(array[pg_temp.id('b.jpg')]);
select is((select faces_status::text from gallery_photos where id = pg_temp.id('b.jpg')), 'none', 'finishing (nobody on it)');
select ok(app.cover_is_public(pg_temp.id('event')), 'is public, although the gallery is not published');
insert into photo_faces (organization_id, photo_id, person_id) values (pg_temp.id('org'), pg_temp.id('b.jpg'), pg_temp.id('Ohne'));
select app.refresh_faces_status(array[pg_temp.id('b.jpg')]);
select ok(not app.cover_is_public(pg_temp.id('event')), 'someone without consent on it: not public');

set local role authenticated;
select set_config('request.jwt.claims', '{"sub": "00000000-0000-4000-8000-0000000000e1", "role": "authenticated", "sms": {"roles": {"test-cover": ["fr"]}}}', true);
update events set cover_photo_id = pg_temp.id('a.jpg') where id = pg_temp.id('event');
select is((select cover_photo_id from events where id = pg_temp.id('event')), pg_temp.id('b.jpg'), 'without events.write nothing changes');
select set_config('request.jwt.claims', '{"sub": "00000000-0000-4000-8000-0000000000e1", "role": "authenticated", "sms": {"roles": {"test-cover": ["ev"]}}}', true);
update events set cover_photo_id = pg_temp.id('a.jpg') where id = pg_temp.id('event');
select is((select cover_photo_id from events where id = pg_temp.id('event')), pg_temp.id('a.jpg'), 'events.write sets it');

reset role;
delete from gallery_photos where id = pg_temp.id('a.jpg');
select is((select cover_photo_id from events where id = pg_temp.id('event')), null, 'deleting the photo removes the cover');
select is((select cover_path from events where id = pg_temp.id('event')), null, 'and its paths');

select * from finish();
rollback;
