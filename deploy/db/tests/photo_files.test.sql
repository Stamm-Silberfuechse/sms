-- Migration 0064: a photo's file is fixed after upload; gallery files are replaced only by their owner or galleries.write (#255). Rolled back.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select plan(13);

select app.apply_config('{"slug": "test-pf", "name": "Stamm P",
  "roles": [{"key": "foto", "name": "Foto", "permissions": ["events.write"]},
            {"key": "galerie", "name": "Galerie", "permissions": ["galleries.write"]}]}');
select app.apply_config('{"slug": "test-pf2", "name": "Stamm Q"}');
create temp table ids (name text primary key, id uuid not null);
grant select on ids to authenticated;
insert into ids select 'org', id from organizations where slug = 'test-pf';
insert into ids select 'other', id from organizations where slug = 'test-pf2';
create function pg_temp.id(n text) returns uuid language sql stable as $$ select id from ids where name = n $$;
grant execute on function pg_temp.id(text) to authenticated;
insert into accounts (id) values ('00000000-0000-4000-8000-0000000000d1'), ('00000000-0000-4000-8000-0000000000d2');
with g as (insert into galleries (organization_id, title) values (pg_temp.id('org'), 'Lager') returning id)
insert into ids select 'gallery', id from g;
with g as (insert into galleries (organization_id, title) values (pg_temp.id('org'), 'Fest') returning id)
insert into ids select 'gallery2', id from g;
with p as (insert into gallery_photos (organization_id, gallery_id, path, thumbnail_path, review, created_by)
  values (pg_temp.id('org'), pg_temp.id('gallery'), pg_temp.id('org') || '/g1/p.jpg', pg_temp.id('org') || '/g1/p-thumb.jpg', 'approved',
          '00000000-0000-4000-8000-0000000000d1') returning id)
insert into ids select 'photo', id from p;
insert into storage.objects (bucket_id, name, owner_id, metadata) values
  ('gallery', pg_temp.id('org') || '/g1/p.jpg', '00000000-0000-4000-8000-0000000000d1', '{"size": 10}'),
  ('gallery', pg_temp.id('org') || '/g1/q.jpg', '00000000-0000-4000-8000-0000000000aa', '{"size": 10}'),
  ('gallery', pg_temp.id('org') || '/g1/r.jpg', '00000000-0000-4000-8000-0000000000aa', '{"size": 10}');

set local role authenticated;
select set_config('request.jwt.claims', '{"sub": "00000000-0000-4000-8000-0000000000d1", "role": "authenticated", "sms": {"roles": {"test-pf": ["foto"]}}}', true);
select set_config('request.headers', '{}', true);

select lives_ok(format($$update gallery_photos set caption = 'Am See' where id = %L$$, pg_temp.id('photo')), 'the uploader still edits the caption');
select throws_ok(format($$update gallery_photos set path = %L where id = %L$$, pg_temp.id('org') || '/g1/q.jpg', pg_temp.id('photo')), '42501', null, 'but can not point the photo at another file');
select throws_ok(format($$update gallery_photos set thumbnail_path = %L where id = %L$$, pg_temp.id('org') || '/g1/q.jpg', pg_temp.id('photo')), '42501', null, 'nor change the thumbnail');
select throws_ok(format($$update gallery_photos set gallery_id = %L where id = %L$$, pg_temp.id('gallery2'), pg_temp.id('photo')), '42501', null, 'nor move it to another gallery');
select throws_ok(format($$update gallery_photos set created_by = null where id = %L$$, pg_temp.id('photo')), '42501', null, 'nor give up the owner');
select is((select count(*)::int from storage.objects where bucket_id = 'gallery' and name = pg_temp.id('org') || '/g1/p.jpg'
           and owner_id = '00000000-0000-4000-8000-0000000000d1'), 1, 'the uploader sees their file');

update storage.objects set metadata = '{"size": 99}' where bucket_id = 'gallery' and name = pg_temp.id('org') || '/g1/p.jpg';
select is((select (metadata ->> 'size')::int from storage.objects where name = pg_temp.id('org') || '/g1/p.jpg'), 99, 'the uploader replaces their own file');
update storage.objects set metadata = '{"size": 99}' where bucket_id = 'gallery' and name = pg_temp.id('org') || '/g1/q.jpg';
select is((select (metadata ->> 'size')::int from storage.objects where name = pg_temp.id('org') || '/g1/q.jpg'), 10, 'but not the file of somebody else');
set local storage.allow_delete_query = 'true';
delete from storage.objects where bucket_id = 'gallery' and name = pg_temp.id('org') || '/g1/q.jpg';
select is((select count(*)::int from storage.objects where name = pg_temp.id('org') || '/g1/q.jpg'), 1, 'and can not delete it');

select set_config('request.jwt.claims', '{"sub": "00000000-0000-4000-8000-0000000000d2", "role": "authenticated", "sms": {"roles": {"test-pf": ["galerie"]}}}', true);
select lives_ok(format($$update gallery_photos set gallery_id = %L where id = %L$$, pg_temp.id('gallery2'), pg_temp.id('photo')), 'a gallery manager moves photos');
delete from storage.objects where bucket_id = 'gallery' and name = pg_temp.id('org') || '/g1/r.jpg';
select is((select count(*)::int from storage.objects where name = pg_temp.id('org') || '/g1/r.jpg'), 0, 'and may delete files of others');
select throws_ok(format($$update gallery_photos set path = %L where id = %L$$, pg_temp.id('other') || '/g1/x.jpg', pg_temp.id('photo')), '42501', null, 'even a gallery manager does not swap the file');

select set_config('request.jwt.claims', '{"sub": "00000000-0000-4000-8000-0000000000d1", "role": "authenticated", "sms": {"roles": {"test-pf": ["foto"]}}}', true);
select throws_ok(format($$insert into gallery_photos (organization_id, gallery_id, path, thumbnail_path) values (%L, %L, %L, %L)$$,
  pg_temp.id('org'), pg_temp.id('gallery'), pg_temp.id('other') || '/g1/x.jpg', pg_temp.id('org') || '/g1/x-thumb.jpg'), '42501', null, 'an upload with a path of another organization is refused');

select * from finish();
rollback;
