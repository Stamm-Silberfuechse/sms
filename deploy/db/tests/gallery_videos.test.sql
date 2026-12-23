-- Migration 0106: videos in galleries (#4). Rolled back.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select plan(19);

select app.apply_config('{"slug": "test-gv", "name": "Stamm V",
  "roles": [{"key": "foto", "name": "Foto", "permissions": ["events.write"]},
            {"key": "medien", "name": "Medien", "permissions": ["media.read", "events.write"]}]}');
create temp table ids (name text primary key, id uuid not null);
grant select on ids to authenticated;
insert into ids select 'org', id from organizations where slug = 'test-gv';
create function pg_temp.id(n text) returns uuid language sql stable as $$ select id from ids where name = n $$;
grant execute on function pg_temp.id(text) to authenticated;
insert into accounts (id) values ('00000000-0000-4000-8000-0000000000e1');
with g as (insert into galleries (organization_id, title) values (pg_temp.id('org'), 'Lagerfeuer') returning id)
insert into ids select 'gallery', id from g;
with e as (insert into events (organization_id, title, starts_at) values (pg_temp.id('org'), 'Lager', now() - interval '1 day') returning id)
insert into ids select 'event', id from e;

-- the bucket and the extension check
select ok((select allowed_mime_types @> array['video/mp4', 'video/quicktime', 'video/webm'] from storage.buckets where id = 'gallery'), 'the gallery bucket takes MP4, MOV and WebM');
select is((select file_size_limit from storage.buckets where id = 'gallery'), 500 * 1024 * 1024::bigint, 'up to 500 MB');
select ok(app.object_ext_ok('gallery', 'o/g/v.MP4') and app.object_ext_ok('gallery', 'o/g/v.mov') and app.object_ext_ok('gallery', 'o/g/v.webm'), 'video extensions are fine in the gallery');
select ok(not app.object_ext_ok('avatars', 'o/p/v.mp4') and not app.object_ext_ok('fundsachen', 'o/f/v.mp4'), 'but nowhere else');
select ok(not app.object_ext_ok('gallery', 'o/g/v.avi') and not app.object_ext_ok('gallery', 'o/g/v.html'), 'other types stay out');
select is(app.gallery_medium('o/g/v.mp4'), 'o/g/v-md.jpg', 'a video''s medium copy is its poster frame');
select is(app.gallery_medium('o/g/p.jpg'), 'o/g/p-md.jpg', 'a photo''s as before');

-- a video row, as the browser writes it
set local role authenticated;
select set_config('request.jwt.claims', '{"sub": "00000000-0000-4000-8000-0000000000e1", "role": "authenticated", "sms": {"roles": {"test-gv": ["foto"]}}}', true);
select set_config('request.headers', '{}', true);
select lives_ok(format($$insert into gallery_photos (organization_id, gallery_id, kind, mime_type, path, thumbnail_path, duration, size)
  values (%L, %L, 'video', 'video/quicktime', %L, %L, 12.5, 400000000)$$, pg_temp.id('org'), pg_temp.id('gallery'),
  pg_temp.id('org') || '/g1/v.mov', pg_temp.id('org') || '/g1/v-thumb.jpg'), 'an uploader adds a video');
reset role;
insert into ids select 'video', id from gallery_photos where path = pg_temp.id('org') || '/g1/v.mov';
set local role authenticated;
select throws_ok(format($$insert into gallery_photos (organization_id, gallery_id, kind, path, thumbnail_path)
  values (%L, %L, 'photo', %L, %L)$$, pg_temp.id('org'), pg_temp.id('gallery'), pg_temp.id('org') || '/g1/x.mp4', pg_temp.id('org') || '/g1/x-thumb.jpg'),
  '23514', null, 'a video file can not pose as a photo');
select throws_ok(format($$insert into gallery_photos (organization_id, gallery_id, kind, mime_type, path, thumbnail_path)
  values (%L, %L, 'video', 'text/html', %L, %L)$$, pg_temp.id('org'), pg_temp.id('gallery'), pg_temp.id('org') || '/g1/y.mp4', pg_temp.id('org') || '/g1/y-thumb.jpg'),
  '23514', null, 'nor carry another type');
select throws_ok(format($$insert into gallery_photos (organization_id, gallery_id, path, thumbnail_path, duration)
  values (%L, %L, %L, %L, 3)$$, pg_temp.id('org'), pg_temp.id('gallery'), pg_temp.id('org') || '/g1/z.jpg', pg_temp.id('org') || '/g1/z-thumb.jpg'),
  '23514', null, 'a photo has no length');
select throws_ok(format($$update gallery_photos set kind = 'photo' where id = %L$$, pg_temp.id('video')), '42501', null, 'the kind is fixed after the upload');
select throws_ok(format($$update gallery_photos set mime_type = 'video/mp4' where id = %L$$, pg_temp.id('video')), '42501', null, 'the type is fixed after the upload');
select lives_ok(format($$update gallery_photos set caption = 'Am Feuer' where id = %L$$, pg_temp.id('video')), 'the caption can still be edited');

-- publishing: the same rule as photos
reset role;
select set_config('request.jwt.claims', '', true);
update galleries set published = true where id = pg_temp.id('gallery');
select ok(not app.photo_is_public(p), 'a pending video is not public') from gallery_photos p where id = pg_temp.id('video');
update gallery_photos set review = 'approved', faces_checked = true where id = pg_temp.id('video');
select app.refresh_faces_status(array[pg_temp.id('video')]);
select ok(app.photo_is_public(p), 'approved and finished: public like a photo') from gallery_photos p where id = pg_temp.id('video');

-- an event cover shows the poster
update events set cover_photo_id = pg_temp.id('video') where id = pg_temp.id('event');
select is((select cover_path from events where id = pg_temp.id('event')), pg_temp.id('org') || '/g1/v-md.jpg', 'a video as event cover shows its poster frame');

-- storage overview: the file and both poster copies are in use
insert into storage.objects (bucket_id, name, owner_id, metadata) values
  ('gallery', pg_temp.id('org') || '/g1/v.mov', null, '{"size": 400000000, "mimetype": "video/quicktime"}'),
  ('gallery', pg_temp.id('org') || '/g1/v-thumb.jpg', null, '{"size": 30000}'),
  ('gallery', pg_temp.id('org') || '/g1/v-md.jpg', null, '{"size": 90000}'),
  ('gallery', pg_temp.id('org') || '/g1/old-md.jpg', null, '{"size": 5}');
select is((select array_agg(name order by name) from app.organization_objects(pg_temp.id('org')) where orphan),
          array[pg_temp.id('org') || '/g1/old-md.jpg'], 'only the stray copy is orphaned: the video and its posters are in use');
select set_config('request.jwt.claims', '{"sub": "00000000-0000-4000-8000-0000000000e1", "role": "authenticated", "sms": {"roles": {"test-gv": ["medien"]}}}', true);
set local role authenticated;
select is((select used_by ->> 'label' from public.media_list(pg_temp.id('org'), 'gallery', 'g1') where name = 'v-md.jpg'), 'Lagerfeuer', 'the file browser names the gallery of a poster copy');

select * from finish();
rollback;
