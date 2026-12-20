-- A member's photo list: the family and taggers see it, others don't; blocked photos never. Rolled back.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select plan(5);

select app.apply_config('{"slug": "test-pp", "name": "Stamm P",
  "roles": [{"key": "fr", "name": "Führungsrunde", "permissions": ["faces.read"]}]}');
create temp table ids (name text primary key, id uuid not null);
grant select on ids to authenticated;
insert into ids select 'org', id from organizations where slug = 'test-pp';
create function pg_temp.id(n text) returns uuid language sql stable as $$ select id from ids where name = n $$;
insert into accounts (id) values ('00000000-0000-4000-8000-0000000000c1'), ('00000000-0000-4000-8000-0000000000c2'), ('00000000-0000-4000-8000-0000000000c3');
with p as (insert into persons (organization_id, first_name, last_name, account_id) values
  (pg_temp.id('org'), 'Kind', 'Test', null),
  (pg_temp.id('org'), 'Mama', 'Test', '00000000-0000-4000-8000-0000000000c1'),
  (pg_temp.id('org'), 'Fremd', 'Test', '00000000-0000-4000-8000-0000000000c2') returning first_name, id)
insert into ids select first_name, id from p;
with h as (insert into households (organization_id, name) values (pg_temp.id('org'), 'Familie Test') returning id)
insert into household_members (organization_id, household_id, person_id, role)
select pg_temp.id('org'), h.id, x.p, x.r::household_role from h, (values (pg_temp.id('Mama'), 'guardian'), (pg_temp.id('Kind'), 'child')) x(p, r);
with g as (insert into galleries (organization_id, title) values (pg_temp.id('org'), 'Lager') returning id)
insert into ids select 'gallery', id from g;
with p as (insert into gallery_photos (organization_id, gallery_id, path, thumbnail_path, review)
  select pg_temp.id('org'), pg_temp.id('gallery'), n || '.jpg', n || '-t.jpg', case n when 'c' then 'blocked' else 'approved' end::photo_review
  from unnest(array['a', 'b', 'c']) n returning path, id)
insert into ids select path, id from p;
insert into photo_faces (organization_id, photo_id, person_id) values
  (pg_temp.id('org'), pg_temp.id('a.jpg'), pg_temp.id('Kind')),
  (pg_temp.id('org'), pg_temp.id('b.jpg'), pg_temp.id('Kind')),
  (pg_temp.id('org'), pg_temp.id('c.jpg'), pg_temp.id('Kind'));

set local role authenticated;
select set_config('request.jwt.claims', '{"sub": "00000000-0000-4000-8000-0000000000c1", "role": "authenticated", "sms": {"roles": {}}}', true);
select is((select count(*)::int from person_photos(pg_temp.id('Kind'))), 2, 'the family sees the tagged photos');
select ok(not exists (select 1 from person_photos(pg_temp.id('Kind')) where thumbnail_path = 'c-t.jpg'), 'but never blocked ones');
select set_config('request.jwt.claims', '{"sub": "00000000-0000-4000-8000-0000000000c3", "role": "authenticated", "sms": {"roles": {"test-pp": ["fr"]}}}', true);
select is((select count(*)::int from person_photos(pg_temp.id('Kind'))), 2, 'faces.read sees them too');
select set_config('request.jwt.claims', '{"sub": "00000000-0000-4000-8000-0000000000c2", "role": "authenticated", "sms": {"roles": {}}}', true);
select is((select count(*)::int from person_photos(pg_temp.id('Kind'))), 0, 'an unrelated member gets nothing');
select is((select count(*)::int from person_photos(pg_temp.id('Fremd'))), 0, 'nor for anybody else');

select * from finish();
rollback;
