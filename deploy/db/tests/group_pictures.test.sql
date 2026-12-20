-- Migration 0058: pictures of groups live in the bucket "avatars" under <org>/groups/<group>/ (#193). Rolled back.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select plan(5);

select app.apply_config('{"slug": "test-gp", "name": "Stamm G", "roles": []}');
create temp table ids (name text primary key, id uuid not null);
insert into ids select 'org', id from organizations where slug = 'test-gp';
create function pg_temp.id(n text) returns uuid language sql stable as $$ select id from ids where name = n $$;
with g as (insert into groups (organization_id, name) values (pg_temp.id('org'), 'Meute') returning id) insert into ids select 'meute', id from g;

update groups set photo_path = pg_temp.id('org') || '/groups/' || pg_temp.id('meute') || '/p.jpg',
                  banner_path = pg_temp.id('org') || '/groups/' || pg_temp.id('meute') || '/b.jpg'
  where id = pg_temp.id('meute');
insert into storage.objects (bucket_id, name) values
  ('avatars', pg_temp.id('org') || '/groups/' || pg_temp.id('meute') || '/p.jpg'),
  ('avatars', pg_temp.id('org') || '/groups/' || pg_temp.id('meute') || '/p-sm.jpg'),
  ('avatars', pg_temp.id('org') || '/groups/' || pg_temp.id('meute') || '/b.jpg'),
  ('avatars', pg_temp.id('org') || '/groups/' || pg_temp.id('meute') || '/old.jpg');

select is((select count(*)::int from app.organization_objects(pg_temp.id('org')) where bucket = 'avatars' and not orphan), 3, 'picture, its -sm copy and the banner are in use');
select is((select count(*)::int from app.organization_objects(pg_temp.id('org')) where bucket = 'avatars' and orphan), 1, 'an old picture is an orphan');

-- without a login nobody reads or writes them
select ok(not app.can_read_object('avatars', pg_temp.id('org') || '/groups/' || pg_temp.id('meute') || '/p.jpg'), 'strangers do not read a group picture');
select ok(not app.can_write_object('avatars', pg_temp.id('org') || '/groups/' || pg_temp.id('meute') || '/new.jpg'), 'nor store one');
select ok(not app.can_read_object('avatars', pg_temp.id('org') || '/' || pg_temp.id('meute') || '/p.jpg'), 'a group id is no person folder');

select * from finish();
rollback;
