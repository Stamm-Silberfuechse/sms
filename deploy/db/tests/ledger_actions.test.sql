-- Kassenbuch, Aktionen und Fahrten (#308): Summen je Aktion über Splits, Aufschlüsselung nach Kategorie, Teilnehmer aus Anmeldungen. Rolled back.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select set_config('sms.via_api', 'on', true);  -- writes of encrypted columns as sms-api does them (#12)
select plan(8);

select app.apply_config('{"slug": "test-lac", "name": "Stamm A", "groups": [{"name": "Stamm A"}],
  "roles": [{"key": "kasse", "name": "Kassenwart", "permissions": ["ledger.write"]}, {"key": "fr", "name": "Führungsrunde", "permissions": ["persons.read"]}]}');
create temp table ids (name text primary key, id uuid not null);
grant select on ids to authenticated;
insert into ids select 'org', id from organizations where slug = 'test-lac';
insert into accounts (id, name, email) values ('00000000-0000-4000-8000-0000000000d1', 'Kasse', 'k@example.org'), ('00000000-0000-4000-8000-0000000000d2', 'Fuchs', 'f@example.org');
insert into ledger_accounts (organization_id, name) select id, 'Giro' from ids where name = 'org';
insert into ledger_categories (organization_id, name) select id, 'Essen' from ids where name = 'org';
insert into ledger_categories (organization_id, name) select id, 'Zuschuss' from ids where name = 'org';
insert into events (organization_id, title, starts_at, ends_at) select id, 'Sommerlager', '2026-07-20 08:00+00', '2026-08-01 08:00+00' from ids where name = 'org';
insert into ledger_actions (organization_id, name, event_id) select o.id, 'Lager A', (select id from events where title = 'Sommerlager') from ids o where o.name = 'org';
insert into ledger_actions (organization_id, name) select id, 'Lager B' from ids where name = 'org';
insert into ids select 'giro', id from ledger_accounts where name = 'Giro';
insert into ids select 'essen', id from ledger_categories where name = 'Essen';
insert into ids select 'zusch', id from ledger_categories where name = 'Zuschuss';
insert into ids select 'a', id from ledger_actions where name = 'Lager A';
insert into ids select 'b', id from ledger_actions where name = 'Lager B';
insert into ids select 'ev', id from events where title = 'Sommerlager';
insert into registration_submissions (organization_id, event_id, contact_name, contact_email) select id, (select id from ids where name = 'ev'), 'Eltern', 'e@example.org' from ids where name = 'org';
insert into event_registrations (organization_id, event_id, submission_id, first_name, last_name, status)
  select (select id from ids where name = 'org'), (select id from ids where name = 'ev'), (select id from registration_submissions where organization_id = (select id from ids where name = 'org') limit 1), 'Kind' || n, 'Test', s::registration_status
  from (values (1, 'registered'), (2, 'registered'), (3, 'cancelled')) v(n, s);

create function pg_temp.entry(dir text, cents bigint, txt text, splits jsonb) returns jsonb language sql as $$
  select jsonb_build_object('organization_id', (select id from ids where name = 'org'), 'account_id', (select id from ids where name = 'giro'),
    'entry_date', '2026-07-25', 'direction', dir, 'amount_cents', cents, 'text', txt, 'splits', splits) $$;
grant execute on function pg_temp.entry(text, bigint, text, jsonb) to authenticated;

set local role authenticated;
select set_config('request.jwt.claims', '{"sub": "00000000-0000-4000-8000-0000000000d1", "role": "authenticated", "sms": {"roles": {"test-lac": ["kasse"]}}}', true);
select save_ledger_entry(pg_temp.entry('out', 9000, 'Großeinkauf', format('[{"action_id": "%s", "category_id": "%s", "amount_cents": 6000}, {"action_id": "%s", "category_id": "%s", "amount_cents": 3000}]',
  (select id from ids where name = 'a'), (select id from ids where name = 'essen'), (select id from ids where name = 'b'), (select id from ids where name = 'essen'))::jsonb), true);
select save_ledger_entry(pg_temp.entry('in', 20000, 'Zuschuss Stadt', format('[{"action_id": "%s", "category_id": "%s", "amount_cents": 20000}]', (select id from ids where name = 'a'), (select id from ids where name = 'zusch'))::jsonb), true);
select save_ledger_entry(pg_temp.entry('out', 1000, 'Entwurf', format('[{"action_id": "%s", "amount_cents": 1000}]', (select id from ids where name = 'a'))::jsonb));
select save_ledger_entry(pg_temp.entry('out', 500, 'Falsch', format('[{"action_id": "%s", "amount_cents": 500}]', (select id from ids where name = 'a'))::jsonb), true);
select reverse_ledger_entry((select id from ledger_entries where text = 'Falsch'));

select is((select income_cents || '/' || expense_cents || '/' || bookings from ledger_action_summary((select id from ids where name = 'org')) where action_id = (select id from ids where name = 'a')), '20500/6500/4',
  'sums of an action: its split of the big purchase, the grant, and the wrong booking and its reversal, which cancel each other in the balance (the draft does not count)');
select is((select income_cents || '/' || expense_cents from ledger_action_summary((select id from ids where name = 'org')) where action_id = (select id from ids where name = 'b')), '0/3000', 'the other split belongs to the other action');
select is((select expense_cents from ledger_action_breakdown((select id from ids where name = 'org'), (select id from ids where name = 'a')) where category_id = (select id from ids where name = 'essen')), 6000::bigint, 'breakdown by category: expenses');
select is((select income_cents from ledger_action_breakdown((select id from ids where name = 'org'), (select id from ids where name = 'a')) where category_id = (select id from ids where name = 'zusch')), 20000::bigint, 'and income');
select is(ledger_action_registrations((select id from ids where name = 'org'), (select id from ids where name = 'a')), 2, 'registered people of the action''s event (not the cancelled)');
select is(ledger_action_registrations((select id from ids where name = 'org'), (select id from ids where name = 'b')), 0, 'none without an event');
select lives_ok($$update ledger_actions set participants = 24, km = 410, km_rate_cents = 30 where name = 'Lager A'$$, 'participants, kilometres and rate are saved');

select set_config('request.jwt.claims', '{"sub": "00000000-0000-4000-8000-0000000000d2", "role": "authenticated", "sms": {"roles": {"test-lac": ["fr"]}}}', true);
select throws_ok($$select * from ledger_action_summary((select id from ids where name = 'org'))$$, '42501', null, 'others get no sums');

select * from finish();
rollback;
