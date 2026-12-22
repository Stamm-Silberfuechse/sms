-- Event registrations: calendar switch, public link, who sees and changes registrations, taking a
-- participant over as a member. Rolled back.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select set_config('sms.via_api', 'on', true);  -- writes of encrypted columns as sms-api does them (#12)
select plan(22);

select app.apply_config('{"slug": "test-reg", "name": "Stamm R",
  "roles": [{"key": "termine", "name": "Termine", "permissions": ["registrations.write"]},
            {"key": "mv", "name": "MV", "permissions": ["persons.write", "persons.read"]}],
  "calendars": [{"key": "fahrten", "name": "Fahrten"}, {"key": "intern", "name": "Intern"}],
  "groups": [{"name": "Stamm R", "children": [{"name": "Sippe"}]}]}');
create temp table ids (name text primary key, id uuid not null);
grant select on ids to authenticated;
insert into ids select 'org', id from organizations where slug = 'test-reg';
create function pg_temp.id(n text) returns uuid language sql stable as $$ select id from ids where name = n $$;
insert into ids select 'sippe', id from groups where name = 'Sippe' and organization_id = pg_temp.id('org');
insert into ids select key, id from calendars where organization_id = pg_temp.id('org');
insert into accounts (id) values ('00000000-0000-4000-8000-0000000000e1'), ('00000000-0000-4000-8000-0000000000e2'),
  ('00000000-0000-4000-8000-0000000000e3');
with p as (insert into persons (organization_id, first_name, last_name, account_id, email) values
  (pg_temp.id('org'), 'Lea', 'Leitung', '00000000-0000-4000-8000-0000000000e1', null),
  (pg_temp.id('org'), 'Paula', 'Mutter', '00000000-0000-4000-8000-0000000000e2', 'paula@example.org'),
  (pg_temp.id('org'), 'Kim', 'Mutter', null, null),
  (pg_temp.id('org'), 'Fremd', 'Person', '00000000-0000-4000-8000-0000000000e3', null) returning first_name, id)
insert into ids select first_name, id from p;
with h as (insert into households (organization_id, name) values (pg_temp.id('org'), 'Familie Mutter') returning id)
insert into ids select 'household', id from h;
insert into household_members (organization_id, household_id, person_id, role) values
  (pg_temp.id('org'), pg_temp.id('household'), pg_temp.id('Paula'), 'guardian'),
  (pg_temp.id('org'), pg_temp.id('household'), pg_temp.id('Kim'), 'child');
insert into group_memberships (organization_id, group_id, person_id, function) values
  (pg_temp.id('org'), pg_temp.id('sippe'), pg_temp.id('Lea'), 'leader');

-- registration needs a calendar that allows it; then the event gets a link
select throws_ok(format($$insert into events (organization_id, calendar_id, title, starts_at, registration)
  values (%L, %L, 'Lager', now() + interval '30 days', true)$$, pg_temp.id('org'), pg_temp.id('fahrten')),
  '23514', null, 'no registration in a calendar that doesn''t allow it');
update calendars set registration_enabled = true where id = pg_temp.id('fahrten');
with e as (insert into events (organization_id, calendar_id, title, starts_at, registration, registration_deadline)
  values (pg_temp.id('org'), pg_temp.id('fahrten'), 'Lager', now() + interval '30 days', true, now() + interval '20 days') returning id)
insert into ids select 'event', id from e;
insert into event_groups (organization_id, event_id, group_id) values (pg_temp.id('org'), pg_temp.id('event'), pg_temp.id('sippe'));
select matches((select registration_slug from events where id = pg_temp.id('event')), '^[A-Za-z0-9_-]{12}$', 'the event gets a URL-safe link');

-- two submissions: Paula (signed in) registers Kim, a new family registers two siblings
with s as (insert into registration_submissions (organization_id, event_id, contact_name, contact_email, account_id)
  values (pg_temp.id('org'), pg_temp.id('event'), 'Paula Mutter', 'paula@example.org', '00000000-0000-4000-8000-0000000000e2') returning id)
insert into ids select 'sub-paula', id from s;
insert into event_registrations (organization_id, event_id, submission_id, person_id, first_name, last_name)
  values (pg_temp.id('org'), pg_temp.id('event'), pg_temp.id('sub-paula'), pg_temp.id('Kim'), 'Kim', 'Mutter');
with s as (insert into registration_submissions (organization_id, event_id, contact_name, contact_email, contact_phone)
  values (pg_temp.id('org'), pg_temp.id('event'), 'Nina Maria Neu', 'nina@example.org', '0151 1') returning id)
insert into ids select 'sub-neu', id from s;
with r as (insert into event_registrations (organization_id, event_id, submission_id, first_name, last_name, birthday, diet, allergies)
  values (pg_temp.id('org'), pg_temp.id('event'), pg_temp.id('sub-neu'), 'Ida', 'Neu', '2015-03-01', 'enc:v1:00000000:dmVnZXRhcmlzY2g=', 'enc:v1:00000000:bnVlc3Nl'),
         (pg_temp.id('org'), pg_temp.id('event'), pg_temp.id('sub-neu'), 'Ben', 'Neu', '2017-05-02', '', '') returning first_name, id)
insert into ids select 'reg-' || first_name, id from r;

set local role authenticated;
-- an unrelated member sees nothing and can't register directly (only through the service)
select set_config('request.jwt.claims', '{"sub": "00000000-0000-4000-8000-0000000000e3", "role": "authenticated", "sms": {"roles": {}}}', true);
select is((select count(*)::int from event_registrations), 0, 'members don''t see other people''s registrations');
select throws_ok(format($$insert into registration_submissions (organization_id, event_id, contact_name, contact_email)
  values (%L, %L, 'x', 'x@example.org')$$, pg_temp.id('org'), pg_temp.id('event')), '42501', null, 'registering goes through the service only');

-- the parent sees and may cancel her child's registration while it's open
select set_config('request.jwt.claims', '{"sub": "00000000-0000-4000-8000-0000000000e2", "role": "authenticated", "sms": {"roles": {}}}', true);
select results_eq('select first_name from event_registrations', array['Kim'], 'parents see their own registrations');
select is((select count(*)::int from registration_submissions), 1, 'and their own submission');
update event_registrations set paid = true;
select is((select count(*)::int from event_registrations where paid), 0, 'but can''t mark them paid');

-- the group's leader and the calendar editors organize
select set_config('request.jwt.claims', '{"sub": "00000000-0000-4000-8000-0000000000e1", "role": "authenticated", "sms": {"roles": {}}}', true);
select is((select count(*)::int from event_registrations), 3, 'leaders of the event''s groups see all registrations');
select lives_ok($$update event_registrations set paid = true where first_name = 'Ida'$$, 'and mark them paid');
select throws_ok(format($$select registration_to_member(%L)$$, pg_temp.id('reg-Ida')), '42501', null,
  'only the member administration takes participants over');
select set_config('request.jwt.claims', '{"sub": "00000000-0000-4000-8000-0000000000e9", "role": "authenticated", "sms": {"roles": {"test-reg": ["termine"]}}}', true);
select is((select count(*)::int from registration_submissions), 2, 'registration managers see all submissions');

-- taking over: siblings end up in one household with the contact as guardian
select set_config('request.jwt.claims', '{"sub": "00000000-0000-4000-8000-0000000000e8", "role": "authenticated", "sms": {"roles": {"test-reg": ["mv"]}}}', true);
select lives_ok(format($$select registration_to_member(%L)$$, pg_temp.id('reg-Ida')), 'member administration takes Ida over');
select lives_ok(format($$select registration_to_member(%L)$$, pg_temp.id('reg-Ben')), 'and her brother');
reset role;
select results_eq($$select p.first_name || ':' || p.status || ':' || hm.role from household_members hm join persons p on p.id = hm.person_id
  where hm.household_id = (select household_id from household_members where person_id = (select person_id from event_registrations where id = pg_temp.id('reg-Ida')))
  order by hm.role, p.first_name$$,
  array['Nina Maria:none:guardian', 'Ben:applicant:child', 'Ida:applicant:child'], 'one household: the contact as guardian, both children as applicants');
-- the ciphertext is bound to the registration's row (#12): sms-api re-encrypts it into the member's health data, the function copies nothing
select is((select count(*)::int from person_details where section = 'health' and person_id = (select person_id from event_registrations where id = pg_temp.id('reg-Ida'))),
  0, 'the function does not copy diet and allergies (sms-api does that, POST /api/sensitive/registrations/:id/to-member)');

-- after the deadline the parent can't cancel any more
update events set registration_deadline = now() - interval '1 hour' where id = pg_temp.id('event');
set local role authenticated;
select set_config('request.jwt.claims', '{"sub": "00000000-0000-4000-8000-0000000000e2", "role": "authenticated", "sms": {"roles": {}}}', true);
delete from event_registrations;
reset role;
select is((select count(*)::int from event_registrations where first_name = 'Kim'), 1, 'no cancelling after the deadline');

-- no waiting list (#163)
select throws_ok(format($$update event_registrations set status = 'waitlist' where id = %L$$, pg_temp.id('reg-Ben')), '23514', null, 'there is no waiting list');

-- payments (#157): method and date only while paid, only the known methods
update event_registrations set paid = true, payment_method = 'cash', paid_on = '2026-06-01' where id = pg_temp.id('reg-Ida');
select results_eq(format($$select payment_method || ':' || paid_on from event_registrations where id = %L$$, pg_temp.id('reg-Ida')),
  array['cash:2026-06-01'], 'a payment keeps method and date');
update event_registrations set paid = false where id = pg_temp.id('reg-Ida');
select results_eq(format($$select payment_method is null and paid_on is null from event_registrations where id = %L$$, pg_temp.id('reg-Ida')),
  array[true], 'unpaying clears method and date');
select throws_ok(format($$update event_registrations set paid = true, payment_method = 'bitcoin' where id = %L$$, pg_temp.id('reg-Ida')),
  '23514', null, 'only direct debit, transfer and cash');
update event_registrations set paid = true, payment_method = 'transfer', paid_on = '2026-06-02', payment_note = 'Teilbetrag' where id = pg_temp.id('reg-Ben');
select is((select payment_note from event_registrations where id = pg_temp.id('reg-Ben')), 'Teilbetrag', 'with a note');
set local role authenticated;
select set_config('request.jwt.claims', '{"sub": "00000000-0000-4000-8000-0000000000e2", "role": "authenticated", "sms": {"roles": {}}}', true);
update event_registrations set payment_method = 'cash', paid_on = '2026-06-03';
reset role;
select is((select count(*)::int from event_registrations where payment_method = 'cash'), 0, 'parents can''t record payments');

select * from finish();
rollback;
