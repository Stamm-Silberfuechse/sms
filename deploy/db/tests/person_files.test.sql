-- Dateien pro Mitglied: Tags (Verwaltung), Verzeichnis der Dateien nur mit documents.read/write, Standard-Tags, Tag mit Dateien nicht löschbar. Rolled back.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select plan(13);

select app.apply_config('{"slug": "test-docs", "name": "Stamm D", "groups": [{"name": "Stamm D"}],
  "roles": [{"key": "reader", "name": "Leser", "permissions": ["documents.read"]},
            {"key": "writer", "name": "Schreiber", "permissions": ["documents.write"]},
            {"key": "member", "name": "Mitglieder", "permissions": ["persons.read"]},
            {"key": "admin", "name": "Admin", "permissions": ["org.admin"]}]}');
create temp table ids (name text primary key, id uuid not null);
grant select on ids to authenticated;
insert into ids select 'org', id from organizations where slug = 'test-docs';
create function pg_temp.id(n text) returns uuid language sql stable as $$ select id from ids where name = n $$;
with p as (insert into persons (organization_id, first_name, last_name) values (pg_temp.id('org'), 'Kind', 'D') returning id)
insert into ids select 'kind', id from p;
insert into accounts (id, name, email) values ('00000000-0000-4000-8000-0000000000a1', 'Admin', 'a@example.org'),
  ('00000000-0000-4000-8000-0000000000a2', 'Leser', 'l@example.org'), ('00000000-0000-4000-8000-0000000000a3', 'Schreiber', 's@example.org'),
  ('00000000-0000-4000-8000-0000000000a4', 'Normal', 'n@example.org');

select is((select count(*)::int from file_tags where organization_id = pg_temp.id('org')), 1, 'a new organization starts with one tag');
select is((select count(*)::int from file_tags where organization_id = pg_temp.id('org') and name = 'Führungszeugnis'), 0, 'and no tag for police certificates (#229)');
select is((select name from file_tags where organization_id = pg_temp.id('org') order by position limit 1), 'Foto-Einverständniserklärung', 'the first is the photo consent');
with t as (insert into file_tags (organization_id, name, position) values (pg_temp.id('org'), 'Vertrag', 9) returning id) insert into ids select 'tag', id from t;
insert into person_files (organization_id, person_id, tag_id, name, storage_path)
  values (pg_temp.id('org'), pg_temp.id('kind'), pg_temp.id('tag'), 'vertrag.pdf', 'x/y/z');

set local role authenticated;
select set_config('request.jwt.claims', '{"sub": "00000000-0000-4000-8000-0000000000a2", "role": "authenticated", "sms": {"roles": {"test-docs": ["reader"]}}}', true);
select is((select count(*)::int from person_files), 1, 'documents.read sees the files');
select is((select count(*)::int from file_tags), 2, 'and the tags');
select throws_ok($$insert into person_files (organization_id, person_id, tag_id, name, storage_path)
  values ((select id from ids where name = 'org'), (select id from ids where name = 'kind'), (select id from ids where name = 'tag'), 'a.pdf', 'q')$$,
  '42501', null, 'but does not write');
select throws_ok($$insert into file_tags (organization_id, name) values ((select id from ids where name = 'org'), 'Neu')$$, '42501', null, 'tags are for the administration only');

select set_config('request.jwt.claims', '{"sub": "00000000-0000-4000-8000-0000000000a3", "role": "authenticated", "sms": {"roles": {"test-docs": ["writer"]}}}', true);
select lives_ok($$insert into person_files (organization_id, person_id, tag_id, name, storage_path)
  values ((select id from ids where name = 'org'), (select id from ids where name = 'kind'), (select id from ids where name = 'tag'), 'b.pdf', 'q')$$, 'documents.write writes');
select is((select count(*)::int from person_files), 2, 'and sees');

select set_config('request.jwt.claims', '{"sub": "00000000-0000-4000-8000-0000000000a4", "role": "authenticated", "sms": {"roles": {"test-docs": ["member"]}}}', true);
select is((select count(*)::int from person_files), 0, 'a member with persons.read sees no files');
select is((select count(*)::int from file_tags), 0, 'and no tags');

select set_config('request.jwt.claims', '{"sub": "00000000-0000-4000-8000-0000000000a1", "role": "authenticated", "sms": {"roles": {"test-docs": ["admin"]}}}', true);
select lives_ok($$insert into file_tags (organization_id, name) values ((select id from ids where name = 'org'), 'Impfpass')$$, 'the administration adds a tag');
select throws_ok($$delete from file_tags where name = 'Vertrag'$$, '23503', null, 'a tag with files can not be deleted');

select * from finish();
rollback;
