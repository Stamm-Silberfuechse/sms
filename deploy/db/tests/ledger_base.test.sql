-- Kassenbuch, Grundlage (#302): Konten, Kategorien und Aktionen. Kassenwart schreibt, Stammesführung und Kassenprüfung lesen, andere sehen nichts. Rolled back.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select plan(14);

select app.apply_config('{"slug": "test-led", "name": "Stamm L", "groups": [{"name": "Stamm L"}],
  "roles": [{"key": "kasse", "name": "Kassenwart", "permissions": ["ledger.write"]},
            {"key": "stafue", "name": "Stammesführung", "permissions": ["ledger.approve"]},
            {"key": "pruefer", "name": "Kassenprüfer", "permissions": ["ledger.read"]},
            {"key": "fr", "name": "Führungsrunde", "permissions": ["persons.read"]}]}');
create temp table ids (name text primary key, id uuid not null);
grant select on ids to authenticated;
insert into ids select 'org', id from organizations where slug = 'test-led';
insert into accounts (id, name, email) values ('00000000-0000-4000-8000-0000000000d1', 'Kasse', 'k@example.org'), ('00000000-0000-4000-8000-0000000000d2', 'Stafue', 's@example.org'),
  ('00000000-0000-4000-8000-0000000000d3', 'Prüfer', 'p@example.org'), ('00000000-0000-4000-8000-0000000000d4', 'Fuchs', 'f@example.org');

select is(app.expand_permissions(array['ledger.approve']), array['ledger.approve', 'ledger.read'], 'approving includes reading');
select is(app.expand_permissions(array['ledger.write']), array['ledger.read', 'ledger.write'], 'writing includes reading');

set local role authenticated;
select set_config('request.jwt.claims', '{"sub": "00000000-0000-4000-8000-0000000000d1", "role": "authenticated", "sms": {"roles": {"test-led": ["kasse"]}}}', true);
select lives_ok($$insert into ledger_accounts (organization_id, name, kind, opening_cents, opening_date) values ((select id from ids where name = 'org'), 'Girokonto', 'bank', 123456, '2026-01-01')$$, 'the treasurer creates an account');
select lives_ok($$insert into ledger_accounts (organization_id, name, kind) values ((select id from ids where name = 'org'), 'Bargeldkasse', 'bar')$$, 'and a cash box');
select lives_ok($$insert into ledger_categories (organization_id, name) values ((select id from ids where name = 'org'), 'Material')$$, 'a category');
select lives_ok($$insert into ledger_actions (organization_id, name, starts_on, ends_on, budget_cents) values ((select id from ids where name = 'org'), 'Sommerlager', '2026-07-20', '2026-08-01', 250000)$$, 'an action with a budget');
select throws_ok($$insert into ledger_accounts (organization_id, name) values ((select id from ids where name = 'org'), 'Girokonto')$$, '23505', null, 'names are unique');
select throws_ok($$insert into ledger_accounts (organization_id, name, kind) values ((select id from ids where name = 'org'), 'Sparbuch', 'tresor')$$, '23514', null, 'only bank or cash');
select throws_ok($$insert into ledger_actions (organization_id, name, starts_on, ends_on) values ((select id from ids where name = 'org'), 'Falsch', '2026-08-01', '2026-07-01')$$, '23514', null, 'the end may not be before the start');
select is((select opening_cents from ledger_accounts where name = 'Girokonto'), 123456::bigint, 'cents are stored as whole numbers');

select set_config('request.jwt.claims', '{"sub": "00000000-0000-4000-8000-0000000000d2", "role": "authenticated", "sms": {"roles": {"test-led": ["stafue"]}}}', true);
select is((select count(*)::int from ledger_accounts), 2, 'the Stammesführung reads');
select set_config('request.jwt.claims', '{"sub": "00000000-0000-4000-8000-0000000000d3", "role": "authenticated", "sms": {"roles": {"test-led": ["pruefer"]}}}', true);
select is((select count(*)::int from ledger_actions), 1, 'the auditor reads');
select throws_ok($$insert into ledger_categories (organization_id, name) values ((select id from ids where name = 'org'), 'Heimlich')$$, '42501', null, 'but does not write');
select set_config('request.jwt.claims', '{"sub": "00000000-0000-4000-8000-0000000000d4", "role": "authenticated", "sms": {"roles": {"test-led": ["fr"]}}}', true);
select is((select count(*)::int from ledger_accounts) + (select count(*)::int from ledger_categories) + (select count(*)::int from ledger_actions), 0, 'others see nothing');

select * from finish();
rollback;
