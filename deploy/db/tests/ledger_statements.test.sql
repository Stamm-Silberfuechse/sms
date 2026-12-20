-- Kassenbuch, Kontoauszüge (#313): Ablage je Konto und Zeitraum, Abgleich mit dem Buchsaldo, Status geprüft. Rolled back.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select plan(11);

select app.apply_config('{"slug": "test-lst", "name": "Stamm K", "groups": [{"name": "Stamm K"}],
  "roles": [{"key": "kasse", "name": "Kassenwart", "permissions": ["ledger.write"]}, {"key": "pruefer", "name": "Kassenprüfer", "permissions": ["ledger.read"]}, {"key": "fr", "name": "Führungsrunde", "permissions": ["persons.read"]}]}');
create temp table ids (name text primary key, id uuid not null);
grant select on ids to authenticated;
insert into ids select 'org', id from organizations where slug = 'test-lst';
insert into accounts (id, name, email) values ('00000000-0000-4000-8000-000000000c01', 'Kasse', 'k@example.org'), ('00000000-0000-4000-8000-000000000c02', 'Prüfer', 'p@example.org'), ('00000000-0000-4000-8000-000000000c03', 'Fuchs', 'f@example.org');
insert into ledger_accounts (organization_id, name, opening_cents, opening_date) select id, 'Giro', 100000, '2026-01-01' from ids where name = 'org';
insert into ledger_categories (organization_id, name) select id, 'Material' from ids where name = 'org';
insert into ids select 'giro', id from ledger_accounts where name = 'Giro';
insert into ids select 'mat', id from ledger_categories where name = 'Material';

set local role authenticated;
select set_config('request.jwt.claims', '{"sub": "00000000-0000-4000-8000-000000000c01", "role": "authenticated", "sms": {"roles": {"test-lst": ["kasse"]}}}', true);
select save_ledger_entry(jsonb_build_object('organization_id', (select id from ids where name = 'org'), 'account_id', (select id from ids where name = 'giro'), 'entry_date', '2026-02-10',
  'direction', 'out', 'amount_cents', 2500, 'text', 'Material', 'splits', jsonb_build_array(jsonb_build_object('category_id', (select id from ids where name = 'mat'), 'amount_cents', 2500))), true);

select lives_ok($$insert into ledger_statements (organization_id, account_id, period_from, period_to, closing_cents, name, mime_type, size, storage_path)
  values ((select id from ids where name = 'org'), (select id from ids where name = 'giro'), '2026-02-01', '2026-02-28', 97500, 'Auszug Februar', 'application/pdf', 10, 'x/s1')$$, 'a statement is stored');
select is((select retain_until from ledger_statements), '2036-12-31'::date, 'and kept until the end of the tenth year after its period');
select is((select book_cents from ledger_statement_balances((select id from ids where name = 'org'))), 97500::bigint, 'the book balance at the end of the period is 1.000 - 25');
select throws_ok($$insert into ledger_statements (organization_id, account_id, period_from, period_to, name, mime_type, size, storage_path)
  values ((select id from ids where name = 'org'), (select id from ids where name = 'giro'), '2026-03-31', '2026-03-01', 'Falsch', 'application/pdf', 1, 'x/s2')$$, '23514', null, 'a period ends after it starts');
select is((ledger_open_points((select id from ids where name = 'org')) ->> 'statements_unreconciled')::int, 1, 'an unreviewed statement is an open point');
select throws_ok($$update ledger_statements set reviewed_at = now()$$, '42501', null, 'the status is not set by hand');
select lives_ok($$select review_ledger_statement((select id from ledger_statements), true)$$, 'the treasurer confirms it');
select is((ledger_open_points((select id from ids where name = 'org')) ->> 'statements_unreconciled')::int, 0, 'which takes it off the list');
select throws_ok($$delete from ledger_statements$$, '42501', null, 'a reviewed statement is not deleted');

select set_config('request.jwt.claims', '{"sub": "00000000-0000-4000-8000-000000000c02", "role": "authenticated", "sms": {"roles": {"test-lst": ["pruefer"]}}}', true);
select throws_ok($$select review_ledger_statement((select id from ledger_statements), false)$$, '42501', null, 'the auditor reads but does not review');
select set_config('request.jwt.claims', '{"sub": "00000000-0000-4000-8000-000000000c03", "role": "authenticated", "sms": {"roles": {"test-lst": ["fr"]}}}', true);
select is((select count(*)::int from ledger_statements), 0, 'others see no statements');

select * from finish();
rollback;
