-- Fotoerlaubnis nach Verwendung: Website (photo_consent), Social Media, Print; Zeitpunkte werden gesetzt, die Taggenden sehen alle drei. Rolled back.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select plan(7);

select app.apply_config('{"slug": "test-uses", "name": "Stamm U", "groups": [{"name": "Stamm U"}],
  "roles": [{"key": "fr", "name": "Führungsrunde", "permissions": ["faces.write"]}]}');
create temp table ids (name text primary key, id uuid not null);
grant select on ids to authenticated;
insert into ids select 'org', id from organizations where slug = 'test-uses';
create function pg_temp.id(n text) returns uuid language sql stable as $$ select id from ids where name = n $$;
with p as (insert into persons (organization_id, first_name, last_name, photo_consent) values
  (pg_temp.id('org'), 'Mit', 'U', true), (pg_temp.id('org'), 'Ohne', 'U', false) returning first_name as n, id)
insert into ids select n, id from p;

select is((select photo_consent_social from persons where id = pg_temp.id('Mit')), false, 'new columns start at false');
update persons set photo_consent_social = true where id = pg_temp.id('Mit');
select isnt((select photo_consent_social_at from persons where id = pg_temp.id('Mit')), null, 'giving social consent sets its time');
select is((select photo_consent_print_at from persons where id = pg_temp.id('Mit')), null, 'and not the time of the others');
update persons set photo_consent_social = false where id = pg_temp.id('Mit');
select is((select photo_consent_social_at from persons where id = pg_temp.id('Mit')), null, 'withdrawing clears the time');
update persons set photo_consent_print = true where id = pg_temp.id('Mit');
select isnt((select photo_consent_print_at from persons where id = pg_temp.id('Mit')), null, 'print has its own time');

insert into accounts (id, name, email) values ('00000000-0000-4000-8000-0000000000f1', 'Tagger', 'tagger@example.org');
set local role authenticated;
select set_config('request.jwt.claims', '{"sub": "00000000-0000-4000-8000-0000000000f1", "role": "authenticated", "sms": {"roles": {"test-uses": ["fr"]}}}', true);
select is((select photo_consent_print from taggable_persons(pg_temp.id('org')) where first_name = 'Mit'), true, 'the tagger sees the print consent');
select is((select count(*)::int from taggable_persons(pg_temp.id('org'))), 2, 'and everyone to tag');

select * from finish();
rollback;
