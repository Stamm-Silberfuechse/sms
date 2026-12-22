-- A person's history, a child moving out into an own household, taking over a participant who is a
-- member already, stale coordinates, mail templates. Rolled back.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select set_config('sms.via_api', 'on', true);  -- writes of encrypted columns as sms-api does them (#12)
select plan(18);

select app.apply_config('{"slug": "test-hist", "name": "Stamm H",
  "roles": [{"key": "mv", "name": "MV", "permissions": ["persons.write", "persons.read"]},
            {"key": "redaktion", "name": "Redaktion", "permissions": ["mails.write"]},
            {"key": "freigabe", "name": "Freigabe", "permissions": ["mails.approve"]},
            {"key": "verwaltung", "name": "Verwaltung", "permissions": ["org.admin"]}],
  "calendars": [{"key": "fahrten", "name": "Fahrten"}],
  "groups": [{"name": "Stamm H", "children": [{"name": "Sippe"}, {"name": "Runde"}]}]}');
create temp table ids (name text primary key, id uuid not null);
grant select on ids to authenticated;
insert into ids select 'org', id from organizations where slug = 'test-hist';
create function pg_temp.id(n text) returns uuid language sql stable as $$ select id from ids where name = n $$;
insert into ids select name, id from groups where name in ('Sippe', 'Runde') and organization_id = pg_temp.id('org');
insert into accounts (id, email) values ('00000000-0000-4000-8000-0000000000f2', 'mama@example.org'),
  ('00000000-0000-4000-8000-0000000000f3', 'tom@example.org');
with p as (insert into persons (organization_id, first_name, last_name, birthday, account_id, mobile) values
  (pg_temp.id('org'), 'Mama', 'Groß', null, '00000000-0000-4000-8000-0000000000f2', '0151 2'),
  (pg_temp.id('org'), 'Tom', 'Groß', '2007-04-01', null, null) returning first_name, id)
insert into ids select first_name, id from p;
with h as (insert into households (organization_id, name, street, zip, city, lat, lon)
  values (pg_temp.id('org'), 'Familie Groß', 'Weg 1', '90402', 'Nürnberg', 49.45, 11.08) returning id)
insert into ids select 'family', id from h;
insert into household_members (organization_id, household_id, person_id, role) values
  (pg_temp.id('org'), pg_temp.id('family'), pg_temp.id('Mama'), 'guardian'),
  (pg_temp.id('org'), pg_temp.id('family'), pg_temp.id('Tom'), 'child');
insert into group_memberships (organization_id, group_id, person_id) values (pg_temp.id('org'), pg_temp.id('Sippe'), pg_temp.id('Tom'));

-- Tom grows up: Sippe -> Runde as leader, gets a login
delete from group_memberships where person_id = pg_temp.id('Tom') and group_id = pg_temp.id('Sippe');
insert into group_memberships (organization_id, group_id, person_id, function) values (pg_temp.id('org'), pg_temp.id('Runde'), pg_temp.id('Tom'), 'member');
update group_memberships set function = 'leader' where person_id = pg_temp.id('Tom');
update persons set account_id = '00000000-0000-4000-8000-0000000000f3' where id = pg_temp.id('Tom');
select results_eq($$select kind || coalesce(':' || coalesce(details ->> 'group', details ->> 'household', details ->> 'email'), '')
  from person_history where person_id = pg_temp.id('Tom') order by id$$,
  array['created', 'household_joined:Familie Groß', 'group_joined:Sippe', 'group_left:Sippe', 'group_joined:Runde',
        'group_function:Runde', 'login_linked:tom@example.org'],
  'joining, leaving, function and login are recorded');

-- registered by his mother for a past event
with e as (insert into events (organization_id, title, starts_at) values (pg_temp.id('org'), 'Lager 2024', now() - interval '300 days') returning id)
insert into ids select 'event', id from e;
with s as (insert into registration_submissions (organization_id, event_id, contact_name, contact_email, account_id)
  values (pg_temp.id('org'), pg_temp.id('event'), 'Mama Groß', 'mama@example.org', '00000000-0000-4000-8000-0000000000f2') returning id)
insert into event_registrations (organization_id, event_id, submission_id, person_id, first_name, last_name, attended)
select pg_temp.id('org'), pg_temp.id('event'), id, pg_temp.id('Tom'), 'Tom', 'Groß', true from s;

-- only the member administration moves a child out
set local role authenticated;
select set_config('request.jwt.claims', '{"sub": "00000000-0000-4000-8000-0000000000f2", "role": "authenticated", "sms": {"roles": {}}}', true);
select is((select count(*)::int from person_history where person_id = pg_temp.id('Tom')), 7, 'the mother sees her child''s history');
select throws_ok(format($$select make_independent(%L)$$, pg_temp.id('Tom')), '42501', null, 'parents can''t move a child out');
select set_config('request.jwt.claims', '{"sub": "00000000-0000-4000-8000-0000000000e8", "role": "authenticated", "sms": {"roles": {"test-hist": ["mv"]}}}', true);
select lives_ok(format($$select make_independent(%L)$$, pg_temp.id('Tom')), 'the member administration moves Tom out');
reset role;

select results_eq($$select h.name || ':' || m.role || ':' || h.city || ':' || (h.lat is not null) from household_members m
  join households h on h.id = m.household_id where m.person_id = pg_temp.id('Tom')$$,
  array['Tom Groß:adult:Nürnberg:true'], 'an own household as adult, with the family''s address');
select results_eq($$select name || ':' || relation || ':' || phone from emergency_contacts where person_id = pg_temp.id('Tom')$$,
  array['Mama Groß:Elternteil:0151 2'], 'the mother is now an emergency contact');
select is((select count(*)::int from household_members where household_id = pg_temp.id('family')), 1, 'the family household keeps the mother');
select results_eq($$select kind from person_history where person_id = pg_temp.id('Tom') order by id desc limit 3$$,
  array['independent', 'household_left', 'household_joined'], 'moving out is recorded');
select is((select person_id from event_registrations where first_name = 'Tom'), pg_temp.id('Tom'), 'his registrations stay his');

set local role authenticated;
select set_config('request.jwt.claims', '{"sub": "00000000-0000-4000-8000-0000000000f2", "role": "authenticated", "sms": {"roles": {}}}', true);
select is((select count(*)::int from person_history where person_id = pg_temp.id('Tom')), 0, 'the mother no longer sees his history');
select is((select count(*)::int from event_registrations), 1, 'but still the registration she made');
select set_config('request.jwt.claims', '{"sub": "00000000-0000-4000-8000-0000000000f3", "role": "authenticated", "sms": {"roles": {}}}', true);
select results_eq('select first_name || '':'' || attended from event_registrations', array['Tom:true'], 'Tom sees his own participation');
reset role;

-- a registration of a child who is a member already links to that member (also other events)
insert into persons (organization_id, first_name, last_name, birthday) values (pg_temp.id('org'), 'Ida', 'Klein', '2015-03-01');
with s as (insert into registration_submissions (organization_id, event_id, contact_name, contact_email)
  values (pg_temp.id('org'), pg_temp.id('event'), 'Papa Klein', 'papa@example.org') returning id)
insert into event_registrations (organization_id, event_id, submission_id, first_name, last_name, birthday)
select pg_temp.id('org'), pg_temp.id('event'), id, n, 'klein', '2015-03-01' from s, unnest(array['Ida', 'ida ']) n;
insert into ids select 'reg-ida', id from event_registrations where first_name = 'Ida' and organization_id = pg_temp.id('org');
set local role authenticated;
select set_config('request.jwt.claims', '{"sub": "00000000-0000-4000-8000-0000000000e8", "role": "authenticated", "sms": {"roles": {"test-hist": ["mv"]}}}', true);
create temp table taken as select registration_to_member(pg_temp.id('reg-ida')) as person;
reset role;
select is((select person from taken), (select id from persons where first_name = 'Ida' and organization_id = pg_temp.id('org')),
  'an existing member is found, not created again');
select is((select count(distinct person_id)::int from event_registrations where lower(trim(first_name)) = 'ida' and person_id is not null and organization_id = pg_temp.id('org')), 1,
  'all registrations of that child are linked');

-- a new address without new coordinates drops the old point
update households set street = 'Gasse 2' where id = pg_temp.id('family');
select ok((select lat is null from households where id = pg_temp.id('family')), 'stale coordinates are dropped');

-- mail templates: editors and approvers read, only the administration manages, one default
set local role authenticated;
select set_config('request.jwt.claims', '{"sub": "00000000-0000-4000-8000-0000000000e7", "role": "authenticated", "sms": {"roles": {"test-hist": ["redaktion"]}}}', true);
select throws_ok(format($$insert into mail_templates (organization_id, name, mjml) values (%L, 'A', '<mjml/>')$$, pg_temp.id('org')),
  '42501', null, 'editors can''t create templates');
select set_config('request.jwt.claims', '{"sub": "00000000-0000-4000-8000-0000000000e6", "role": "authenticated", "sms": {"roles": {"test-hist": ["freigabe"]}}}', true);
select throws_ok(format($$insert into mail_templates (organization_id, name, mjml) values (%L, 'A', '<mjml/>')$$, pg_temp.id('org')),
  '42501', null, 'approvers can''t create templates either');
select set_config('request.jwt.claims', '{"sub": "00000000-0000-4000-8000-0000000000e6", "role": "authenticated", "sms": {"roles": {"test-hist": ["verwaltung"]}}}', true);
insert into mail_templates (organization_id, name, mjml, is_default) values (pg_temp.id('org'), 'A', '<mjml/>', true);
insert into mail_templates (organization_id, name, mjml, is_default) values (pg_temp.id('org'), 'B', '<mjml/>', true);
select set_config('request.jwt.claims', '{"sub": "00000000-0000-4000-8000-0000000000e7", "role": "authenticated", "sms": {"roles": {"test-hist": ["redaktion"]}}}', true);
select results_eq('select name || '':'' || is_default from mail_templates order by name', array['A:false', 'B:true'],
  'one default per organization; editors see the templates');
reset role;

select * from finish();
rollback;
