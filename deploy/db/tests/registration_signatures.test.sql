-- Unterschrift bei der Anmeldung: nur mit signatures.read lesbar, nur verschlüsselt speicherbar, von niemandem über die API schreibbar. Rolled back.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select plan(7);

select app.apply_config('{"slug": "test-sign", "name": "Stamm S", "groups": [{"name": "Stamm S"}],
  "roles": [{"key": "stafue", "name": "Stammesführung", "permissions": ["signatures.read", "registrations.write"]},
            {"key": "fr", "name": "Führungsrunde", "permissions": ["registrations.read"]}]}');
create temp table ids (name text primary key, id uuid not null);
grant select on ids to authenticated;
insert into ids select 'org', id from organizations where slug = 'test-sign';
create function pg_temp.id(n text) returns uuid language sql stable as $$ select id from ids where name = n $$;
with e as (insert into events (organization_id, title, starts_at) values (pg_temp.id('org'), 'Lager', now() + interval '30 days') returning id)
insert into ids select 'event', id from e;
with s as (insert into registration_submissions (organization_id, event_id, contact_name, contact_email)
  values (pg_temp.id('org'), pg_temp.id('event'), 'Mama', 'mama@example.org') returning id)
insert into ids select 'sub', id from s;
insert into accounts (id, name, email) values ('00000000-0000-4000-8000-0000000000b1', 'Stafue', 's@example.org'), ('00000000-0000-4000-8000-0000000000b2', 'FR', 'f@example.org');

select throws_ok($$insert into registration_signatures (submission_id, organization_id, image, signed_name, consent_version)
  values ((select id from ids where name = 'sub'), (select id from ids where name = 'org'), 'iVBORw0KGgo=', 'Mama', 'v1')$$,
  '23514', null, 'a picture in clear text is refused');
select lives_ok($$insert into registration_signatures (submission_id, organization_id, image, signed_name, consent_version)
  values ((select id from ids where name = 'sub'), (select id from ids where name = 'org'), 'enc:v1:0123abcd:AAAAAAAAAAAAAAAAAAAAAAAA', 'Mama', 'v1')$$, 'an encrypted one is stored');
select throws_ok($$insert into registration_signatures (submission_id, organization_id, image, signed_name, consent_version)
  values ((select id from ids where name = 'sub'), (select id from ids where name = 'org'), '', 'Mama', 'v1')$$, '23514', null, 'and not an empty one');

set local role authenticated;
select set_config('request.jwt.claims', '{"sub": "00000000-0000-4000-8000-0000000000b1", "role": "authenticated", "sms": {"roles": {"test-sign": ["stafue"]}}}', true);
select is((select count(*)::int from registration_signatures), 1, 'signatures.read sees it');
delete from registration_signatures;
select is((select count(*)::int from registration_signatures), 1, 'but can not delete it');
select set_config('request.jwt.claims', '{"sub": "00000000-0000-4000-8000-0000000000b2", "role": "authenticated", "sms": {"roles": {"test-sign": ["fr"]}}}', true);
select is((select count(*)::int from registration_signatures), 0, 'registrations.read alone does not see it');
select throws_ok($$insert into registration_signatures (submission_id, organization_id, image, signed_name, consent_version)
  values ((select id from ids where name = 'sub'), (select id from ids where name = 'org'), 'enc:v1:0123abcd:AAAAAAAAAAAAAAAAAAAAAAAA', 'x', 'v1')$$,
  '42501', null, 'nobody writes through the API');

select * from finish();
rollback;
