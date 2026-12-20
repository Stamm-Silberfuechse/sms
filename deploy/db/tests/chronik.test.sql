-- Chronik: which events are listed (calendar default, event override), photo shifting, mottos. Rolled back.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select plan(15);

select app.apply_config('{"slug": "test-chronik", "name": "Stamm K",
  "roles": [{"key": "gal", "name": "Fotos", "permissions": ["galleries.write"]}],
  "calendars": [{"key": "lager", "name": "Lager"}, {"key": "gruppe", "name": "Gruppenstunden"}]}');
select app.apply_config('{"slug": "test-chronik-b", "name": "Stamm L", "roles": [{"key": "gal", "name": "Fotos", "permissions": ["galleries.write"]}]}');
create temp table ids (name text primary key, id uuid not null);
grant select on ids to authenticated;
insert into ids select 'org', id from organizations where slug = 'test-chronik';
create function pg_temp.id(n text) returns uuid language sql stable as $$ select id from ids where name = n $$;
insert into ids select 'lager', id from calendars where organization_id = pg_temp.id('org') and key = 'lager';
insert into ids select 'gruppe', id from calendars where organization_id = pg_temp.id('org') and key = 'gruppe';
update calendars set in_chronik = false where id = pg_temp.id('gruppe');

insert into events (organization_id, calendar_id, title, starts_at, in_chronik) values
  (pg_temp.id('org'), pg_temp.id('lager'), 'Sommerlager', '2022-07-20 10:00+02', null),
  (pg_temp.id('org'), pg_temp.id('gruppe'), 'Gruppenstunde', '2022-07-21 17:00+02', null),
  (pg_temp.id('org'), pg_temp.id('gruppe'), 'Besondere Gruppenstunde', '2022-07-22 17:00+02', true),
  (pg_temp.id('org'), pg_temp.id('lager'), 'Nicht in der Chronik', '2022-07-23 17:00+02', false),
  (pg_temp.id('org'), null, 'Ohne Kalender', '2022-08-01 17:00+02', null),
  (pg_temp.id('org'), pg_temp.id('lager'), 'Zukunft', now() + interval '10 days', null);
with g as (insert into galleries (organization_id, title, event_id) select pg_temp.id('org'), 'Lager', id from events where title = 'Sommerlager' returning id)
insert into ids select 'gallery', id from g;
with p as (insert into gallery_photos (organization_id, gallery_id, path, thumbnail_path, taken_at)
  select pg_temp.id('org'), pg_temp.id('gallery'), n || '.jpg', n || '-t.jpg', '2022-07-20 12:00+02' from unnest(array['a', 'b']) n returning path, id)
insert into ids select path, id from p;
update gallery_photos set review = 'approved' where gallery_id = pg_temp.id('gallery');
insert into accounts (id) values ('00000000-0000-4000-8000-0000000000f1'), ('00000000-0000-4000-8000-0000000000f2');

set local role authenticated;
select set_config('request.jwt.claims', '{"sub": "00000000-0000-4000-8000-0000000000f1", "role": "authenticated", "sms": {"roles": {"test-chronik": ["gal"]}}}', true);
select results_eq(format('select title from chronik(%L, 2022) order by starts_at', pg_temp.id('org')),
  array['Sommerlager', 'Besondere Gruppenstunde', 'Ohne Kalender'],
  'listed: calendar default on, event override on, no calendar; not: calendar off, event override off');
select is((select count(*)::int from chronik(pg_temp.id('org'), extract(year from now())::int)), 0, 'future events never');
select is((select photo_count from chronik(pg_temp.id('org'), 2022) where title = 'Sommerlager'), 2, 'photo count');
select is((select cover_path from chronik(pg_temp.id('org'), 2022) where title = 'Sommerlager'), 'a-t.jpg', 'cover falls back to a photo');
select is((select entries from chronik_years(pg_temp.id('org')) where year = 2022), 3, 'years count the same entries');

select is(shift_photo_times(array[pg_temp.id('a.jpg'), pg_temp.id('b.jpg')], 60), 2, 'shifting changes the photos the caller may edit');
select is((select taken_at from gallery_photos where id = pg_temp.id('a.jpg')), '2022-07-20 13:00+02'::timestamptz, 'by the given minutes');
select is((select taken_at_source from gallery_photos where id = pg_temp.id('a.jpg')), 'manual', 'and marks the time as manual');

insert into chronik_mottos (organization_id, year, motto) values (pg_temp.id('org'), 2022, 'Vollgas');
select is((select motto from chronik_years(pg_temp.id('org')) where year = 2022), 'Vollgas', 'a gallery manager sets the motto');

select set_config('request.jwt.claims', '{"sub": "00000000-0000-4000-8000-0000000000f2", "role": "authenticated", "sms": {"roles": {}}}', true);
select is((select count(*)::int from chronik(pg_temp.id('org'), 2022)), 0, 'someone outside the organization gets nothing');
select is(shift_photo_times(array[pg_temp.id('a.jpg')], 60), 0, 'and cannot shift photos');
select throws_ok(format($$insert into chronik_mottos (organization_id, year, motto) values (%L, 2023, 'x')$$, pg_temp.id('org')), '42501', null, 'nor write a motto');
select is((select count(*)::int from chronik_years(pg_temp.id('org'))), 0, 'nor see the years');

select is((select count(*)::int from account_names(array['00000000-0000-4000-8000-0000000000f1'::uuid])), 0, 'account_names: an account without a person in the caller''s organization stays hidden');
select is((select count(*)::int from account_names(array[]::uuid[])), 0, 'and nothing for an empty list');

select * from finish();
rollback;
