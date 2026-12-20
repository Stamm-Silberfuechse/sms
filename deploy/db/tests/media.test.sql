-- Photos: upload rights, review rights, publishing rule, consent date; event series; file overview.
-- Rolled back.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select plan(17);

select app.apply_config('{"slug": "test-media", "name": "Stamm F",
  "roles": [{"key": "foto", "name": "Foto", "permissions": ["galleries.write"]},
            {"key": "admin", "name": "Admin", "permissions": ["org.admin"]}],
  "groups": [{"name": "Stamm F", "children": [{"name": "Sippe"}]}]}');
create temp table ids (name text primary key, id uuid not null);
grant select on ids to authenticated;
insert into ids select 'org', id from organizations where slug = 'test-media';
insert into ids select 'sippe', id from groups where name = 'Sippe' and organization_id = (select id from ids where name = 'org');
create function pg_temp.id(n text) returns uuid language sql stable as $$ select id from ids where name = n $$;
insert into accounts (id) values ('00000000-0000-4000-8000-0000000000d1'), ('00000000-0000-4000-8000-0000000000d2');
with p as (insert into persons (organization_id, first_name, last_name, account_id, photo_consent) values
  (pg_temp.id('org'), 'Lena', 'Leiterin', '00000000-0000-4000-8000-0000000000d1', true),
  (pg_temp.id('org'), 'Kai', 'Kind', null, false),
  (pg_temp.id('org'), 'Mo', 'Mitglied', '00000000-0000-4000-8000-0000000000d2', true) returning first_name, id)
insert into ids select first_name, id from p;
insert into group_memberships (organization_id, group_id, person_id, function) values
  (pg_temp.id('org'), pg_temp.id('sippe'), pg_temp.id('Lena'), 'leader');
with e as (insert into events (organization_id, title, starts_at) values (pg_temp.id('org'), 'Hike', now() - interval '3 days') returning id)
insert into ids select 'event', id from e;
with g as (insert into galleries (organization_id, event_id, title) values (pg_temp.id('org'), pg_temp.id('event'), 'Hike') returning id)
insert into ids select 'gallery', id from g;

-- a group leader uploads; a plain member can't
set local role authenticated;
select set_config('request.jwt.claims', '{"sub": "00000000-0000-4000-8000-0000000000d1", "role": "authenticated", "sms": {"roles": {}}}', true);
select lives_ok(format($$insert into gallery_photos (organization_id, gallery_id, path, thumbnail_path) values (%L, %L, %L || '/g/a.jpg', %L || '/g/a-t.jpg'), (%L, %L, %L || '/g/b.jpg', %L || '/g/b-t.jpg')$$,
  pg_temp.id('org'), pg_temp.id('gallery'), pg_temp.id('org'), pg_temp.id('org'), pg_temp.id('org'), pg_temp.id('gallery'), pg_temp.id('org'), pg_temp.id('org')), 'group leaders upload photos');
select throws_ok($$update gallery_photos set review = 'approved'$$, '42501', null, 'but can''t approve them');
select lives_ok($$update gallery_photos set caption = 'Gipfel' where path like '%/g/a.jpg'$$, 'uploaders edit their captions');
select ok(app.can_write_object('gallery', pg_temp.id('org') || '/' || pg_temp.id('gallery') || '/x.jpg'), 'leaders may store gallery files');

select set_config('request.jwt.claims', '{"sub": "00000000-0000-4000-8000-0000000000d2", "role": "authenticated", "sms": {"roles": {}}}', true);
select throws_ok(format($$insert into gallery_photos (organization_id, gallery_id, path, thumbnail_path) values (%L, %L, 'c.jpg', 'c-t.jpg')$$,
  pg_temp.id('org'), pg_temp.id('gallery')), '42501', null, 'plain members can''t upload');
select is((select count(*)::int from gallery_photos), 2, 'but see the gallery''s photos');
select ok(not app.can_write_object('gallery', pg_temp.id('org') || '/' || pg_temp.id('gallery') || '/x.jpg'), 'nor store gallery files');

-- the photo manager reviews; the publishing rule
select set_config('request.jwt.claims', '{"sub": "00000000-0000-4000-8000-0000000000d3", "role": "authenticated", "sms": {"roles": {"test-media": ["foto"]}}}', true);
select lives_ok($$update gallery_photos set review = 'approved', faces_checked = true$$, 'photo managers approve and finish the tagging');
select isnt((select reviewed_by from gallery_photos limit 1), null, 'the review records who');
reset role;
select is((select count(*)::int from gallery_photos p where p.gallery_id = pg_temp.id('gallery') and app.photo_is_public(p)), 0, 'nothing is public while the gallery isn''t published');
update galleries set published = true where id = pg_temp.id('gallery');
select is((select count(*)::int from gallery_photos p where p.gallery_id = pg_temp.id('gallery') and app.photo_is_public(p)), 2, 'published: approved photos with consented people are public');
insert into photo_faces (organization_id, photo_id, box, person_id)
  select pg_temp.id('org'), id, '{"x":0,"y":0,"w":0.1,"h":0.1}', pg_temp.id('Kai') from gallery_photos where path like '%/g/b.jpg';
select is((select count(*)::int from gallery_photos p where p.gallery_id = pg_temp.id('gallery') and app.photo_is_public(p)), 1, 'a recognized person without consent keeps the photo private');
update gallery_photos set faces_checked = false where path like '%/g/a.jpg';
select is((select count(*)::int from gallery_photos p where p.gallery_id = pg_temp.id('gallery') and app.photo_is_public(p)), 0, 'tagging not finished: private');

-- consent date
update persons set photo_consent = true where id = pg_temp.id('Kai');
select isnt((select photo_consent_at from persons where id = pg_temp.id('Kai')), null, 'giving consent records the date');
update persons set photo_consent = false where id = pg_temp.id('Kai');
select is((select photo_consent_at from persons where id = pg_temp.id('Kai')), null, 'withdrawing clears it');

-- series: only event managers
set local role authenticated;
select set_config('request.jwt.claims', '{"sub": "00000000-0000-4000-8000-0000000000d2", "role": "authenticated", "sms": {"roles": {}}}', true);
select throws_ok(format($$insert into event_series (organization_id, rule) values (%L, '{"freq": "weekly"}')$$, pg_temp.id('org')),
  '42501', null, 'members can''t create event series');

-- file overview: organization admins only
select throws_ok(format($$select public.storage_overview(%L)$$, pg_temp.id('org')), '42501', null, 'members get no file overview');

select * from finish();
rollback;
