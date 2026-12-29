-- Access rules, tested as real logins would hit them: role "authenticated" plus the token claims
-- Authentik issues. Runs in one transaction that is rolled back; nothing stays behind.
--     python3 sms-admin.py test
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select set_config('sms.via_api', 'on', true);  -- writes of encrypted columns as sms-api does them (#12)
select plan(57);

-- ---------------------------------------------------------------------------------------------
-- Fixture: two organizations; families, a group leader, role holders
-- ---------------------------------------------------------------------------------------------
create temp table ids (name text primary key, id uuid not null);
grant select on ids to authenticated;
create function pg_temp.id(n text) returns uuid language sql stable as $$ select id from ids where name = n $$;

select app.apply_config('{"slug": "test-a", "name": "Stamm A", "member_number_start": 100,
  "roles": [{"key": "kasse", "name": "Kasse", "permissions": ["persons.read", "bank.write"]},
            {"key": "fr", "name": "Führungsrunde", "permissions": ["persons.read", "health.write", "mails.write", "events.write"]},
            {"key": "stafue", "name": "Stammesführung", "permissions": ["persons.read", "persons.write", "groups.write", "mails.write", "mails.approve"]}],
  "group_kinds": [{"key": "sippe", "name": "Sippe"}],
  "groups": [{"name": "Stamm A", "children": [{"name": "Sippe Falken", "kind": "sippe"}, {"name": "Sippe Wölfe", "kind": "sippe"}]}]}');
select app.apply_config('{"slug": "test-b", "name": "Stamm B", "roles": [{"key": "admin", "name": "Admin", "permissions": ["all"]}]}');
insert into ids select 'A', id from organizations where slug = 'test-a';
insert into ids select 'B', id from organizations where slug = 'test-b';
insert into ids select 'falken', id from groups where name = 'Sippe Falken';
insert into ids select 'woelfe', id from groups where name = 'Sippe Wölfe';

insert into accounts (id, email) values
  ('00000000-0000-4000-8000-0000000000a1', 'mama@x'), ('00000000-0000-4000-8000-0000000000a2', 'papa@x'),
  ('00000000-0000-4000-8000-0000000000a3', 'fremd@x'), ('00000000-0000-4000-8000-0000000000a4', 'leiter@x');
with p as (
  insert into persons (organization_id, first_name, last_name, account_id) values
    (pg_temp.id('A'), 'Mama', 'Müller', '00000000-0000-4000-8000-0000000000a1'),
    (pg_temp.id('A'), 'Papa', 'Müller', '00000000-0000-4000-8000-0000000000a2'),
    (pg_temp.id('A'), 'Kim', 'Müller', null),
    (pg_temp.id('A'), 'Ben', 'Müller', null),
    (pg_temp.id('A'), 'Fremd', 'Schmidt', '00000000-0000-4000-8000-0000000000a3'),
    (pg_temp.id('A'), 'Lea', 'Leiterin', '00000000-0000-4000-8000-0000000000a4'),
    (pg_temp.id('B'), 'Bea', 'Anders', null)
  returning first_name, id)
insert into ids select first_name, id from p;
with h as (insert into households (organization_id, name) values (pg_temp.id('A'), 'Familie Müller') returning id)
insert into ids select 'home', id from h;
insert into household_members (organization_id, household_id, person_id, role) values
  (pg_temp.id('A'), pg_temp.id('home'), pg_temp.id('Mama'), 'guardian'),
  (pg_temp.id('A'), pg_temp.id('home'), pg_temp.id('Papa'), 'guardian'),
  (pg_temp.id('A'), pg_temp.id('home'), pg_temp.id('Kim'), 'child'),
  (pg_temp.id('A'), pg_temp.id('home'), pg_temp.id('Ben'), 'child');
insert into group_memberships (organization_id, group_id, person_id, function) values
  (pg_temp.id('A'), pg_temp.id('falken'), pg_temp.id('Lea'), 'leader'),
  (pg_temp.id('A'), pg_temp.id('falken'), pg_temp.id('Kim'), 'member'),
  (pg_temp.id('A'), pg_temp.id('woelfe'), pg_temp.id('Ben'), 'member');
insert into person_details (organization_id, person_id, section, data) values
  (pg_temp.id('A'), pg_temp.id('Kim'), 'health', '{"allergies": "enc:v1:00000000:bnVlc3Nl"}'),
  (pg_temp.id('A'), pg_temp.id('Kim'), 'bank', '{"iban": "enc:v1:00000000:REUwMA=="}'),
  (pg_temp.id('A'), pg_temp.id('Ben'), 'health', '{"allergies": "enc:v1:00000000:a2VpbmU="}');
insert into events (organization_id, title, starts_at) values (pg_temp.id('A'), 'Pfingstlager', now());
insert into mails (organization_id, sender, subject) values (pg_temp.id('A'), 'sms', 'Elternbrief') returning id as mail_id \gset

-- ---------------------------------------------------------------------------------------------
select is((select member_no from persons where id = pg_temp.id('Mama')), 100, 'member numbers start at the configured number');
select is((select member_no from persons where id = pg_temp.id('Ben')), 103, 'and count up per organization');
select is((select member_no from persons where id = pg_temp.id('Bea')), 1, 'each organization has its own numbers');
select throws_ok(format($$insert into group_memberships (organization_id, group_id, person_id)
  values (%L, %L, %L)$$, pg_temp.id('B'), pg_temp.id('falken'), pg_temp.id('Bea')), '23503', null,
  'rows cannot point into another organization (composite foreign keys)');
insert into persons (organization_id, first_name, last_name, status) values (pg_temp.id('A'), 'Nur', 'Elternteil', 'none')
  returning id as parent_id \gset
select is((select member_no from persons where id = :'parent_id'), null, 'non-members (e.g. parents) get no member number');
update persons set status = 'active' where id = :'parent_id';
select is((select member_no from persons where id = :'parent_id'), 106, 'and get the next one when they join (#134)');
update persons set status = 'none' where id = :'parent_id';
select is((select member_no from persons where id = :'parent_id'), 106, 'which stays when they leave the membership again');
select throws_ok(format($$insert into persons (organization_id, first_name, last_name, member_no) values (%L, 'Null', 'X', 0)$$, pg_temp.id('A')),
  '23514', null, 'member numbers are positive');
select throws_ok(format($$update persons set member_no = 100 where id = %L$$, pg_temp.id('Kim')), '23505', null, 'and unique per organization');
insert into persons (organization_id, first_name, last_name, member_no) values (pg_temp.id('A'), 'Alt', 'Import', 900);
insert into persons (organization_id, first_name, last_name) values (pg_temp.id('A'), 'Neu', 'Danach') returning member_no as after_import \gset
select is(:after_import, 901, 'the import keeps the old numbers, counting goes on above the highest');

-- ---------------------------------------------------------------------------------------------
-- Guardian: sees and edits self and the children, nothing else
-- ---------------------------------------------------------------------------------------------
set local role authenticated;
select set_config('request.jwt.claims', '{"sub": "00000000-0000-4000-8000-0000000000a1", "role": "authenticated", "sms": {"admin": false, "roles": {}}}', true);
select results_eq('select first_name from persons order by first_name', array['Ben', 'Kim', 'Mama'],
  'guardian sees self and the household''s children');
select is((select count(*)::int from person_details where section = 'health'), 2, 'guardian sees the children''s health data');
select is((select count(*)::int from person_details where section = 'bank'), 1, 'guardian sees the children''s bank data');
select lives_ok(format($$update persons set nickname = 'Kimi' where id = %L$$, pg_temp.id('Kim')), 'guardian edits a child');
select throws_ok(format($$update persons set member_no = 999 where id = %L$$, pg_temp.id('Kim')), '42501', null,
  'guardian cannot change the member number');
select throws_ok(format($$update persons set account_id = auth.uid() where id = %L$$, pg_temp.id('Kim')), '42501', null,
  'guardian cannot link a login to a person');
select throws_ok(format($$insert into persons (organization_id, first_name, last_name) values (%L, 'Neu', 'X')$$, pg_temp.id('A')),
  '42501', null, 'guardian cannot create persons');
select lives_ok(format($$insert into emergency_contacts (organization_id, person_id, name) values (%L, %L, 'Oma')$$,
  pg_temp.id('A'), pg_temp.id('Kim')), 'guardian adds an emergency contact for a child');
select is((select count(*)::int from households), 1, 'guardian sees the own household');
select results_eq('select title from events', array['Pfingstlager'], 'a family belongs to the organization: sees its events');
select is((select count(*)::int from mails), 0, 'but no newsletters drafts');
select throws_ok(format($$insert into events (organization_id, title, starts_at) values (%L, 'X', now())$$, pg_temp.id('A')),
  '42501', null, 'and cannot create events');
select is((select jsonb_array_length(public.me() -> 'persons')), 3, 'me() lists the persons the login acts for');
select is((select public.me() -> 'organizations' -> 0 ->> 'slug'), 'test-a', 'me() lists the organization');
select ok(app.can_write_object('avatars', pg_temp.id('A') || '/' || pg_temp.id('Kim') || '/foto.jpg'), 'guardian may upload the child''s photo');
select ok(not app.can_write_object('avatars', pg_temp.id('A') || '/' || pg_temp.id('Fremd') || '/foto.jpg'), 'but not anyone else''s');

-- the second guardian of the same household sees the same children
select set_config('request.jwt.claims', '{"sub": "00000000-0000-4000-8000-0000000000a2", "role": "authenticated", "sms": {"roles": {}}}', true);
select results_eq('select first_name from persons order by first_name', array['Ben', 'Kim', 'Papa'], 'second guardian sees the children too');

-- ---------------------------------------------------------------------------------------------
-- Unrelated member: only themself
-- ---------------------------------------------------------------------------------------------
select set_config('request.jwt.claims', '{"sub": "00000000-0000-4000-8000-0000000000a3", "role": "authenticated", "sms": {"roles": {}}}', true);
select results_eq('select first_name from persons', array['Fremd'], 'an unrelated member sees only themself');
select is((select count(*)::int from person_details), 0, 'and no one else''s health or bank data');
select is((select count(*)::int from emergency_contacts), 0, 'nor emergency contacts');
select is((select count(*)::int from households), 0, 'nor households');

-- ---------------------------------------------------------------------------------------------
-- Group leader (no role): the members of the led group, with health data, nothing else
-- ---------------------------------------------------------------------------------------------
select set_config('request.jwt.claims', '{"sub": "00000000-0000-4000-8000-0000000000a4", "role": "authenticated", "sms": {"roles": {}}}', true);
select results_eq('select first_name from persons order by first_name', array['Kim', 'Lea'], 'leader sees the group''s members');
select results_eq($$select data ->> 'allergies' from person_details where section = 'health'$$, array['enc:v1:00000000:bnVlc3Nl'],
  'leader sees their health data (for trips)');
select is((select count(*)::int from person_details where section = 'bank'), 0, 'but not their bank data');
select is((select count(*)::int from emergency_contacts), 1, 'and their emergency contacts');
select throws_ok(format($$insert into group_memberships (organization_id, group_id, person_id) values (%L, %L, %L)$$,
  pg_temp.id('A'), pg_temp.id('falken'), pg_temp.id('Ben')), '42501', null, 'leader can not take a person into the own group that they can not see (#253)');
select is((select count(*)::int from persons), 2, 'and still sees nobody new');
select throws_ok(format($$insert into group_memberships (organization_id, group_id, person_id, function) values (%L, %L, %L, 'leader')$$,
  pg_temp.id('A'), pg_temp.id('falken'), pg_temp.id('Fremd')), '42501', null, 'leader cannot appoint leaders');
select throws_ok(format($$insert into group_memberships (organization_id, group_id, person_id) values (%L, %L, %L)$$,
  pg_temp.id('A'), pg_temp.id('woelfe'), pg_temp.id('Fremd')), '42501', null, 'nor change other groups');

-- ---------------------------------------------------------------------------------------------
-- Roles from the token
-- ---------------------------------------------------------------------------------------------
select set_config('request.jwt.claims', '{"sub": "00000000-0000-4000-8000-0000000000f1", "role": "authenticated", "sms": {"roles": {"test-a": ["kasse"]}}}', true);
select is((select count(*)::int from persons), 9, 'treasurer sees all persons of the organization');
select is((select count(*)::int from person_details where section = 'bank'), 1, 'and bank data');
select is((select count(*)::int from person_details where section = 'health'), 0, 'but no health data');

select set_config('request.jwt.claims', '{"sub": "00000000-0000-4000-8000-0000000000f2", "role": "authenticated", "sms": {"roles": {"test-a": ["fr", "kasse"]}}}', true);
select is((select count(*)::int from person_details), 3, 'several roles add up (health from one, bank from the other)');
select lives_ok(format($$update mails set subject = 'Elternbrief Juni', status = 'pending' where id = %L$$, :'mail_id'),
  'newsletter writer edits and submits');
select throws_ok(format($$update mails set status = 'approved' where id = %L$$, :'mail_id'), '42501', null,
  'but cannot approve');

select set_config('request.jwt.claims', '{"sub": "00000000-0000-4000-8000-0000000000f3", "role": "authenticated", "sms": {"roles": {"test-a": ["stafue"]}}}', true);
select lives_ok(format($$update mails set status = 'approved' where id = %L$$, :'mail_id'), 'Stammesführung approves');
select is((select approved_by from mails where id = :'mail_id'), '00000000-0000-4000-8000-0000000000f3'::uuid, 'approval records who');
select throws_ok(format($$update mails set status = 'sent' where id = %L$$, :'mail_id'), '42501', null, 'only the backend marks mails as sent');
select throws_ok(format($$update persons set member_no = 500 where id = %L$$, pg_temp.id('Kim')), '42501', null,
  'not even Stammesführung changes a member number (#132)');
select throws_ok(format($$update persons set member_no = null where id = %L$$, pg_temp.id('Kim')), '42501', null, 'or removes it');
select throws_ok(format($$insert into persons (organization_id, first_name, last_name, member_no) values (%L, 'Eigen', 'X', 77)$$, pg_temp.id('A')),
  '42501', null, 'nor brings one along when creating a person');
insert into persons (organization_id, first_name, last_name) values (pg_temp.id('A'), 'Neu', 'Stafue') returning member_no as by_stafue \gset
select is(:by_stafue, 902, 'the database gives the next number');
insert into persons (organization_id, first_name, last_name, status) values (pg_temp.id('A'), 'Erst', 'Elternteil', 'none') returning id as later_id \gset
update persons set status = 'active' where id = :'later_id';
select is((select member_no from persons where id = :'later_id'), 903, 'Stammesführung makes a parent a member: the next number');

-- an admin of organization B sees nothing of A
select set_config('request.jwt.claims', '{"sub": "00000000-0000-4000-8000-0000000000f4", "role": "authenticated", "sms": {"roles": {"test-b": ["admin"]}}}', true);
select results_eq('select first_name from persons', array['Bea'], 'roles only count in their own organization');
select throws_ok(format($$insert into persons (organization_id, first_name, last_name) values (%L, 'X', 'Y')$$, pg_temp.id('A')),
  '42501', null, 'and cannot write into another organization');

select set_config('request.jwt.claims', '{"sub": "00000000-0000-4000-8000-0000000000f5", "role": "authenticated", "sms": {"admin": true, "roles": {}}}', true);
select ok((select count(*) from persons where organization_id in (pg_temp.id('A'), pg_temp.id('B'))) = 12, 'platform admin sees every organization');

-- anonymous: no table access at all
reset role;
set local role anon;
select throws_ok('select * from persons', '42501', null, 'anonymous has no access to tables');

select * from finish();
rollback;
