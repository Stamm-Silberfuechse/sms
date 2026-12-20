-- Media overview: media.read required, folders and files below an organization's prefix, uploader and usage. Rolled back.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select plan(12);

select app.apply_config('{"slug": "test-medialist", "name": "Stamm M",
  "roles": [{"key": "mr", "name": "Medien", "permissions": ["media.read"]}, {"key": "none", "name": "Nichts", "permissions": ["persons.read"]}]}');
create temp table ids (name text primary key, id uuid not null);
grant select on ids to authenticated;
insert into ids select 'org', id from organizations where slug = 'test-medialist';
create function pg_temp.id(n text) returns uuid language sql stable as $$ select id from ids where name = n $$;
insert into accounts (id, name) values ('00000000-0000-4000-8000-0000000000b1', 'Hochlader');
with p as (insert into persons (organization_id, first_name, last_name) values (pg_temp.id('org'), 'Anna', 'Avatar') returning id)
insert into ids select 'person', id from p;
with g as (insert into galleries (organization_id, title) values (pg_temp.id('org'), 'Sommerlager') returning id)
insert into ids select 'gallery', id from g;
update persons set photo_path = pg_temp.id('org') || '/' || pg_temp.id('person') || '/a.jpg' where id = pg_temp.id('person');
insert into gallery_photos (organization_id, gallery_id, path, thumbnail_path) values
  (pg_temp.id('org'), pg_temp.id('gallery'), pg_temp.id('org') || '/g1/p.jpg', pg_temp.id('org') || '/g1/p-thumb.jpg');
insert into storage.objects (bucket_id, name, owner_id, metadata) values
  ('avatars', pg_temp.id('org') || '/' || pg_temp.id('person') || '/a.jpg', '00000000-0000-4000-8000-0000000000b1', '{"size": 1000, "mimetype": "image/jpeg"}'),
  ('avatars', pg_temp.id('org') || '/' || pg_temp.id('person') || '/lost.jpg', null, '{"size": 50, "mimetype": "image/jpeg"}'),
  ('gallery', pg_temp.id('org') || '/g1/p.jpg', null, '{"size": 4000}'),
  ('gallery', pg_temp.id('org') || '/g1/p-thumb.jpg', null, '{"size": 300}'),
  ('gallery', '00000000-0000-4000-8000-00000000ffff/x/y.jpg', null, '{"size": 9}');

set local role authenticated;
select set_config('request.jwt.claims', '{"sub": "00000000-0000-4000-8000-0000000000b2", "role": "authenticated", "sms": {"roles": {"test-medialist": ["none"]}}}', true);
select throws_ok(format($$select * from public.media_list(%L, 'gallery')$$, pg_temp.id('org')), '42501', null, 'without media.read there is no list');
select throws_ok(format($$select * from public.media_buckets(%L)$$, pg_temp.id('org')), '42501', null, 'and no totals');

select set_config('request.jwt.claims', '{"sub": "00000000-0000-4000-8000-0000000000b2", "role": "authenticated", "sms": {"roles": {"test-medialist": ["mr"]}}}', true);
select is((select count(*)::int from public.media_list(pg_temp.id('org'), 'gallery') where kind = 'folder'), 1, 'the gallery bucket has one folder at the top');
select is((select files from public.media_list(pg_temp.id('org'), 'gallery') where kind = 'folder'), 2, 'with two files (nothing of another organization)');
select is((select count(*)::int from public.media_list(pg_temp.id('org'), 'gallery', 'g1') where kind = 'file'), 2, 'its files are listed');
select is((select used_by ->> 'label' from public.media_list(pg_temp.id('org'), 'gallery', 'g1') where name = 'p-thumb.jpg'), 'Sommerlager', 'a thumbnail is used by its gallery');
select is((select uploader from public.media_list(pg_temp.id('org'), 'avatars', pg_temp.id('person')::text) where name = 'a.jpg'), 'Hochlader', 'the uploader is named');
select is((select used_by ->> 'label' from public.media_list(pg_temp.id('org'), 'avatars', pg_temp.id('person')::text) where name = 'a.jpg'), 'Anna Avatar', 'an avatar is used by its person');
select ok((select used_by is null from public.media_list(pg_temp.id('org'), 'avatars', pg_temp.id('person')::text) where name = 'lost.jpg'), 'an unused file has no user');
select is((select bytes + copy_bytes from public.media_buckets(pg_temp.id('org')) where bucket = 'gallery'), 4300::bigint, 'totals per bucket count the organization only');
select is((select copies from public.media_buckets(pg_temp.id('org')) where bucket = 'gallery'), 1, 'smaller copies are counted apart from the files');
select throws_ok(format($$select * from public.media_list(%L, 'secret')$$, pg_temp.id('org')), '22023', null, 'only known buckets');

select * from finish();
rollback;
