-- Newsletter recipients (app.mail_recipient_rows / public.mail_recipients). Rolled back.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select plan(9);

select app.apply_config('{"slug": "test-mail", "name": "Stamm M",
  "roles": [{"key": "presse", "name": "Presse", "permissions": ["mails.write"]}],
  "groups": [{"name": "Stamm M", "children": [{"name": "Sippe", "children": [{"name": "Kleine Sippe"}]}, {"name": "Rover"}]}]}');
create temp table ids (name text primary key, id uuid not null);
grant select on ids to authenticated;
insert into ids select 'org', id from organizations where slug = 'test-mail';
insert into ids select name, id from groups where organization_id = (select id from ids where name = 'org');
create function pg_temp.id(n text) returns uuid language sql stable as $$ select id from ids where name = n $$;

with p as (
  insert into persons (organization_id, first_name, last_name, status, email, member_until) values
    (pg_temp.id('org'), 'Kind', 'Eins', 'active', null, null),                 -- in the subgroup, no own email
    (pg_temp.id('org'), 'Jugend', 'Zwei', 'active', 'Jugend@Example.org', null), -- own email (mixed case)
    (pg_temp.id('org'), 'Ex', 'Drei', 'former', 'ex@example.org', current_date),       -- former: never
    (pg_temp.id('org'), 'Mutter', 'Eins', 'none', 'mutter@example.org', null),
    (pg_temp.id('org'), 'Ronja', 'Vier', 'active', 'ronja@example.org', null)  -- other group: not included
  returning first_name, id)
insert into ids select first_name, id from p;
with h as (insert into households (organization_id, name, email) values (pg_temp.id('org'), 'Familie Eins', 'MUTTER@example.org') returning id)
insert into ids select 'home', id from h;
insert into household_members (organization_id, household_id, person_id, role) values
  (pg_temp.id('org'), pg_temp.id('home'), pg_temp.id('Kind'), 'child'),
  (pg_temp.id('org'), pg_temp.id('home'), pg_temp.id('Mutter'), 'guardian');
insert into group_memberships (organization_id, group_id, person_id) values
  (pg_temp.id('org'), pg_temp.id('Kleine Sippe'), pg_temp.id('Kind')),
  (pg_temp.id('org'), pg_temp.id('Sippe'), pg_temp.id('Jugend')),
  (pg_temp.id('org'), pg_temp.id('Sippe'), pg_temp.id('Ex')),
  (pg_temp.id('org'), pg_temp.id('Rover'), pg_temp.id('Ronja'));
with m as (insert into mails (organization_id, sender, subject, extra_recipients)
           values (pg_temp.id('org'), 'sms', 'Test', array['jugend@example.org', 'kein-email', 'Presse@Zeitung.de']) returning id)
insert into ids select 'mail', id from m;
insert into mail_recipient_groups (organization_id, mail_id, group_id) values (pg_temp.id('org'), pg_temp.id('mail'), pg_temp.id('Sippe'));

select results_eq($$select email from app.mail_recipient_rows(pg_temp.id('mail')) order by email$$,
  array['jugend@example.org', 'mutter@example.org', 'presse@zeitung.de'],
  'subgroup members reach their guardians; own emails, extras; each address once, lower case');
select is((select via from app.mail_recipient_rows(pg_temp.id('mail')) where email = 'mutter@example.org'), 'guardian',
  'a guardian''s address counts as the guardian, not the household');
select ok(not exists (select 1 from app.mail_recipient_rows(pg_temp.id('mail')) where email = 'ex@example.org'), 'former members get nothing');
select ok(not exists (select 1 from app.mail_recipient_rows(pg_temp.id('mail')) where email = 'ronja@example.org'), 'other groups get nothing');
select ok(not exists (select 1 from app.mail_recipient_rows(pg_temp.id('mail')) where email = 'kein-email'), 'invalid addresses are dropped');

update mails set include_guardians = false where id = pg_temp.id('mail');
select results_eq($$select email from app.mail_recipient_rows(pg_temp.id('mail')) order by email$$,
  array['jugend@example.org', 'presse@zeitung.de'], 'without guardians: only members'' own addresses and extras');

set local role authenticated;
select set_config('request.jwt.claims', '{"sub": "00000000-0000-4000-8000-0000000000e1", "role": "authenticated", "sms": {"roles": {"test-mail": ["presse"]}}}', true);
select is((public.mail_recipients(pg_temp.id('mail')) ->> 'count')::int, 2, 'newsletter writers see the recipient preview');
select throws_ok($$select app.mail_recipient_rows(pg_temp.id('mail'))$$, '42501', null, 'the raw function is not callable from the app');
select set_config('request.jwt.claims', '{"sub": "00000000-0000-4000-8000-0000000000e2", "role": "authenticated", "sms": {"roles": {}}}', true);
select throws_ok($$select public.mail_recipients(pg_temp.id('mail'))$$, '42501', null, 'others get no preview');

select * from finish();
rollback;
