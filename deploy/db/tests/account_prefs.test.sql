-- Mein Konto: preferences belong to the login; the newsletter choice covers the login's addresses and skips them in
-- the recipient list. Rolled back.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select plan(10);

select app.apply_config('{"slug": "test-prefs", "name": "Stamm P", "groups": [{"name": "Stamm P", "children": [{"name": "Meute"}]}]}');
create temp table ids (name text primary key, id uuid not null);
grant select on ids to authenticated;
insert into ids select 'org', id from organizations where slug = 'test-prefs';
create function pg_temp.id(n text) returns uuid language sql stable as $$ select id from ids where name = n $$;
insert into ids select 'meute', id from groups where name = 'Meute' and organization_id = pg_temp.id('org');
insert into accounts (id, name, email) values ('00000000-0000-4000-8000-0000000000d1', 'Mama', 'mama@example.org'),
  ('00000000-0000-4000-8000-0000000000d2', 'Fremd', 'fremd@example.org');
with p as (insert into persons (organization_id, first_name, last_name, email, account_id) values
  (pg_temp.id('org'), 'Mama', 'P', 'mama-privat@example.org', '00000000-0000-4000-8000-0000000000d1'),
  (pg_temp.id('org'), 'Kind', 'P', null, null),
  (pg_temp.id('org'), 'Fremd', 'F', null, '00000000-0000-4000-8000-0000000000d2') returning first_name || last_name as n, id)
insert into ids select n, id from p;
with h as (insert into households (organization_id, name, email) values (pg_temp.id('org'), 'H', 'familie@example.org') returning id)
insert into ids select 'household', id from h;
insert into household_members (organization_id, household_id, person_id, role) values
  (pg_temp.id('org'), pg_temp.id('household'), pg_temp.id('MamaP'), 'guardian'), (pg_temp.id('org'), pg_temp.id('household'), pg_temp.id('KindP'), 'child');
insert into group_memberships (organization_id, group_id, person_id, function) values (pg_temp.id('org'), pg_temp.id('meute'), pg_temp.id('KindP'), 'member');
with m as (insert into mails (organization_id, sender, subject, include_guardians) values (pg_temp.id('org'), 'Stamm', 'Rundmail', true) returning id)
insert into ids select 'mail', id from m;
insert into mail_recipient_groups (organization_id, mail_id, group_id) values (pg_temp.id('org'), pg_temp.id('mail'), pg_temp.id('meute'));

select is((select count(*)::int from app.mail_recipient_rows(pg_temp.id('mail'))), 2, 'before: the guardian''s and the household''s address get the newsletter');

set local role authenticated;
select set_config('request.jwt.claims', '{"sub": "00000000-0000-4000-8000-0000000000d1", "role": "authenticated", "sms": {"roles": {}}}', true);
insert into account_preferences (account_id, key, enabled) values ('00000000-0000-4000-8000-0000000000d1', 'push:feed', false);
select is((select count(*)::int from account_preferences), 1, 'a login stores its own preference');
select throws_ok($$insert into account_preferences (account_id, key, enabled) values ('00000000-0000-4000-8000-0000000000d1', 'bogus', false)$$, '23514', null, 'only known keys');
select throws_ok($$insert into account_preferences (account_id, key, enabled) values ('00000000-0000-4000-8000-0000000000d2', 'push', false)$$, '42501', null, 'not for another login');
select ok(public.newsletter_enabled(pg_temp.id('org')), 'newsletters are on by default');
select public.set_newsletter(pg_temp.id('org'), false);
select ok(not public.newsletter_enabled(pg_temp.id('org')), 'switching them off is remembered');

reset role;
select is((select count(*)::int from mail_optouts where organization_id = pg_temp.id('org')), 3, 'for the login, its person and the household address');
select is((select count(*)::int from app.mail_recipient_rows(pg_temp.id('mail'))), 0, 'and the newsletter skips those addresses');

set local role authenticated;
select set_config('request.jwt.claims', '{"sub": "00000000-0000-4000-8000-0000000000d2", "role": "authenticated", "sms": {"roles": {}}}', true);
select is((select count(*)::int from account_preferences), 0, 'another login sees none of it');
select set_config('request.jwt.claims', '{"sub": "00000000-0000-4000-8000-0000000000d1", "role": "authenticated", "sms": {"roles": {}}}', true);
select public.set_newsletter(pg_temp.id('org'), true);
reset role;
select is((select count(*)::int from app.mail_recipient_rows(pg_temp.id('mail'))), 2, 'switching them on again restores the recipients');

select * from finish();
rollback;
