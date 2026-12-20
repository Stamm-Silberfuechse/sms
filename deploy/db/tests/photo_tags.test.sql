-- People on photos: who tags, who sees the tags, and the automatic decision about publishing from
-- the tags and the members' photo consent. Rolled back.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select plan(20);

select app.apply_config('{"slug": "test-tag", "name": "Stamm T",
  "roles": [{"key": "fr", "name": "Führungsrunde", "permissions": ["faces.write"]},
            {"key": "foto", "name": "Fotos", "permissions": ["galleries.write"]}]}');
create temp table ids (name text primary key, id uuid not null);
grant select on ids to authenticated;
insert into ids select 'org', id from organizations where slug = 'test-tag';
create function pg_temp.id(n text) returns uuid language sql stable as $$ select id from ids where name = n $$;
insert into accounts (id) values ('00000000-0000-4000-8000-0000000000c1'), ('00000000-0000-4000-8000-0000000000c2');
with p as (insert into persons (organization_id, first_name, last_name, photo_consent, account_id) values
  (pg_temp.id('org'), 'Mit', 'Erlaubnis', true, null),
  (pg_temp.id('org'), 'Ohne', 'Erlaubnis', false, null),
  (pg_temp.id('org'), 'Vater', 'Erlaubnis', false, '00000000-0000-4000-8000-0000000000c1'),
  (pg_temp.id('org'), 'Fremd', 'Mitglied', false, '00000000-0000-4000-8000-0000000000c2') returning first_name, id)
insert into ids select first_name, id from p;
with h as (insert into households (organization_id, name) values (pg_temp.id('org'), 'Familie Erlaubnis') returning id)
insert into household_members (organization_id, household_id, person_id, role)
select pg_temp.id('org'), h.id, x.p, x.r::household_role from h, (values (pg_temp.id('Vater'), 'guardian'), (pg_temp.id('Ohne'), 'child')) x(p, r);
with g as (insert into galleries (organization_id, title, published) values (pg_temp.id('org'), 'Lager', true) returning id)
insert into ids select 'gallery', id from g;
with p as (insert into gallery_photos (organization_id, gallery_id, path, thumbnail_path, review)
  select pg_temp.id('org'), pg_temp.id('gallery'), n || '.jpg', n || '-t.jpg', 'approved' from unnest(array['a', 'b', 'c']) n
  returning path, id)
insert into ids select path, id from p;

create function pg_temp.status(photo text) returns text language sql as $$ select faces_status::text from gallery_photos where id = pg_temp.id(photo) $$;
create function pg_temp.public(photo text) returns boolean language sql as $$ select app.photo_is_public(p) from gallery_photos p where id = pg_temp.id(photo) $$;

select is(pg_temp.status('a.jpg'), 'unchecked', 'a new photo is unchecked');
select ok(not pg_temp.public('a.jpg'), 'and not public');

set local role authenticated;
select set_config('request.jwt.claims', '{"sub": "00000000-0000-4000-8000-0000000000e1", "role": "authenticated", "sms": {"roles": {"test-tag": ["fr"]}}}', true);
-- a: Mit (consent), finished -> public
select lives_ok(format($$insert into photo_faces (organization_id, photo_id, person_id, box) values (%L, %L, %L, '{"x":0.1,"y":0.1,"w":0.2,"h":0.3}')$$,
  pg_temp.id('org'), pg_temp.id('a.jpg'), pg_temp.id('Mit')), 'taggers tag a person with a box');
select throws_ok(format($$insert into photo_faces (organization_id, photo_id, person_id) values (%L, %L, %L)$$,
  pg_temp.id('org'), pg_temp.id('a.jpg'), pg_temp.id('Mit')), '23505', null, 'once per photo');
select is(set_faces_checked(array[pg_temp.id('a.jpg')], true), 1, 'and finish the photo');
update gallery_photos set review = 'blocked' where id = pg_temp.id('a.jpg');
select is((select review::text from gallery_photos where id = pg_temp.id('a.jpg')), 'approved', 'but don''t review');
-- b: Ohne (no consent) without a box -> blocked
select lives_ok(format($$insert into photo_faces (organization_id, photo_id, person_id) values (%L, %L, %L)$$,
  pg_temp.id('org'), pg_temp.id('b.jpg'), pg_temp.id('Ohne')), 'a person without a box');
select is(set_faces_checked(array[pg_temp.id('b.jpg'), pg_temp.id('c.jpg')], true), 2, 'several photos finished at once');
-- c: someone unknown, and someone not recognizable
insert into photo_faces (organization_id, photo_id, identity, box) values
  (pg_temp.id('org'), pg_temp.id('c.jpg'), 'unrecognizable', '{"x":0.5,"y":0.5,"w":0.05,"h":0.05}');
reset role;

select is(pg_temp.status('a.jpg') || '/' || pg_temp.public('a.jpg'), 'consented/true', 'consent of everyone on it: public');
select is(pg_temp.status('b.jpg') || '/' || pg_temp.public('b.jpg'), 'unconsented/false', 'someone without consent: private');
select is(pg_temp.status('c.jpg') || '/' || pg_temp.public('c.jpg'), 'none/true', 'only an unrecognizable face: public');

insert into photo_faces (organization_id, photo_id, identity) values (pg_temp.id('org'), pg_temp.id('c.jpg'), 'unknown');
select is(pg_temp.status('c.jpg') || '/' || pg_temp.public('c.jpg'), 'unconsented/false', 'an unknown person blocks');

-- consent decides, also afterwards
update persons set photo_consent = true where id = pg_temp.id('Ohne');
select is(pg_temp.status('b.jpg') || '/' || pg_temp.public('b.jpg'), 'consented/true', 'giving consent publishes her photos');
update persons set photo_consent = false where id = pg_temp.id('Mit');
select is(pg_temp.status('a.jpg') || '/' || pg_temp.public('a.jpg'), 'unconsented/false', 'withdrawing it hides his at once');

-- automatic suggestions publish nothing until confirmed
update persons set photo_consent = true where id = pg_temp.id('Mit');
insert into photo_faces (organization_id, photo_id, person_id, source, confidence, confirmed)
values (pg_temp.id('org'), pg_temp.id('b.jpg'), pg_temp.id('Vater'), 'auto', 0.71, false);
select is(pg_temp.status('b.jpg'), 'unchecked', 'an unconfirmed suggestion: unchecked');
update photo_faces set confirmed = true, source = 'manual' where person_id = pg_temp.id('Vater');
select is(pg_temp.status('b.jpg'), 'unconsented', 'confirmed: the father has no consent');

-- the status can't be set by hand
update gallery_photos set faces_status = 'none' where id = pg_temp.id('b.jpg');
select is(pg_temp.status('b.jpg'), 'unconsented', 'faces_status is derived');

-- who sees tags: the family their own ones; other members none
set local role authenticated;
select set_config('request.jwt.claims', '{"sub": "00000000-0000-4000-8000-0000000000c1", "role": "authenticated", "sms": {"roles": {}}}', true);
select is((select count(*)::int from photo_faces), 2, 'the father sees where he and his child are tagged');
select set_config('request.jwt.claims', '{"sub": "00000000-0000-4000-8000-0000000000c2", "role": "authenticated", "sms": {"roles": {}}}', true);
select is((select count(*)::int from photo_faces) + (select count(*)::int from taggable_persons(pg_temp.id('org'))), 0,
  'other members see no tags and no tag list');
select throws_ok(format($$select set_faces_checked(array[%L]::uuid[], false)$$, pg_temp.id('a.jpg')), '42501', null, 'nor finish photos');
reset role;

select * from finish();
rollback;
