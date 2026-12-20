-- Smaller image copies (-sm avatars, -md gallery photos) belong to their original: not orphans. Rolled back.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select plan(4);

select app.apply_config('{"slug": "test-variants", "name": "Stamm V"}');
create temp table ids (name text primary key, id uuid not null);
insert into ids select 'org', id from organizations where slug = 'test-variants';
create function pg_temp.id(n text) returns uuid language sql stable as $$ select id from ids where name = n $$;
with p as (insert into persons (organization_id, first_name, last_name) values (pg_temp.id('org'), 'A', 'B') returning id)
insert into ids select 'person', id from p;
with g as (insert into galleries (organization_id, title) values (pg_temp.id('org'), 'G') returning id)
insert into ids select 'gallery', id from g;

update persons set photo_path = pg_temp.id('org') || '/' || pg_temp.id('person') || '/a1.jpg' where id = pg_temp.id('person');
insert into gallery_photos (organization_id, gallery_id, path, thumbnail_path) values
  (pg_temp.id('org'), pg_temp.id('gallery'), pg_temp.id('org') || '/g/p1.jpg', pg_temp.id('org') || '/g/p1-thumb.jpg');
insert into storage.objects (bucket_id, name) values
  ('avatars', pg_temp.id('org') || '/' || pg_temp.id('person') || '/a1.jpg'), ('avatars', pg_temp.id('org') || '/' || pg_temp.id('person') || '/a1-sm.jpg'),
  ('avatars', pg_temp.id('org') || '/' || pg_temp.id('person') || '/old.jpg'),
  ('gallery', pg_temp.id('org') || '/g/p1.jpg'), ('gallery', pg_temp.id('org') || '/g/p1-thumb.jpg'), ('gallery', pg_temp.id('org') || '/g/p1-md.jpg'),
  ('gallery', pg_temp.id('org') || '/g/p2-md.jpg');

select is((select count(*)::int from app.organization_objects(pg_temp.id('org')) where bucket = 'avatars' and not orphan), 2, 'avatar and its -sm copy are in use');
select is((select count(*)::int from app.organization_objects(pg_temp.id('org')) where bucket = 'avatars' and orphan), 1, 'an old avatar is an orphan');
select is((select count(*)::int from app.organization_objects(pg_temp.id('org')) where bucket = 'gallery' and not orphan), 3, 'photo, thumbnail and -md copy are in use');
select is((select name from app.organization_objects(pg_temp.id('org')) where bucket = 'gallery' and orphan), pg_temp.id('org') || '/g/p2-md.jpg', 'a copy without original is an orphan');

select * from finish();
rollback;
