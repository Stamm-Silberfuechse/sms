-- Kassenbuch, Kontoauszüge importieren (#18): Zeilen nur über sms-api, unveränderlich, Entwurf/Verknüpfen/Ignorieren, Dubletten, Buchsaldo. Rolled back.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select plan(18);

select app.apply_config('{"slug": "test-lbi", "name": "Stamm B", "groups": [{"name": "Stamm B"}],
  "roles": [{"key": "kasse", "name": "Kassenwart", "permissions": ["ledger.write"]}, {"key": "pruefer", "name": "Kassenprüfer", "permissions": ["ledger.read"]}, {"key": "fr", "name": "Führungsrunde", "permissions": ["persons.read"]}]}');
create temp table ids (name text primary key, id uuid not null);
grant select on ids to authenticated;
insert into ids select 'org', id from organizations where slug = 'test-lbi';
insert into accounts (id, name, email) values ('00000000-0000-4000-8000-000000000d01', 'Kasse', 'k@example.org'), ('00000000-0000-4000-8000-000000000d02', 'Prüfer', 'p@example.org'), ('00000000-0000-4000-8000-000000000d03', 'Fuchs', 'f@example.org');
insert into ledger_accounts (organization_id, name, opening_cents, opening_date) select id, 'Giro', 100000, '2026-01-01' from ids where name = 'org';
insert into ledger_categories (organization_id, name) select id, 'Beiträge' from ids where name = 'org';
insert into ids select 'giro', id from ledger_accounts where name = 'Giro';
insert into ids select 'cat', id from ledger_categories where name = 'Beiträge';

set local role authenticated;
select set_config('request.jwt.claims', '{"sub": "00000000-0000-4000-8000-000000000d01", "role": "authenticated", "sms": {"roles": {"test-lbi": ["kasse"]}}}', true);
select throws_ok($$insert into ledger_bank_imports (organization_id, account_id, name, format) select (select id from ids where name = 'org'), (select id from ids where name = 'giro'), 'x.csv', 'csv'$$,
  '42501', null, 'a file is imported through sms-api only');
select set_config('sms.via_api', 'on', true);
insert into ledger_bank_imports (id, organization_id, account_id, name, format) values ('00000000-0000-4000-8000-0000000000e1', (select id from ids where name = 'org'), (select id from ids where name = 'giro'), 'umsaetze.csv', 'csv');
select lives_ok($$insert into ledger_bank_lines (id, organization_id, account_id, import_id, booking_date, direction, amount_cents, counterparty, purpose, fingerprint) values
  ('00000000-0000-4000-8000-0000000000f1', (select id from ids where name = 'org'), (select id from ids where name = 'giro'), '00000000-0000-4000-8000-0000000000e1', '2026-03-02', 'in', 4800, 'Erika Muster', 'Beitrag 2026 Max', 'fp-aaaaaaaaaaaaaaaa'),
  ('00000000-0000-4000-8000-0000000000f2', (select id from ids where name = 'org'), (select id from ids where name = 'giro'), '00000000-0000-4000-8000-0000000000e1', '2026-03-03', 'out', 1999, 'Baumarkt', 'Material', 'fp-bbbbbbbbbbbbbbbb'),
  ('00000000-0000-4000-8000-0000000000f3', (select id from ids where name = 'org'), (select id from ids where name = 'giro'), '00000000-0000-4000-8000-0000000000e1', '2026-03-04', 'out', 500, 'Bank', 'Kontoführung', 'fp-cccccccccccccccc')$$,
  'sms-api stores the rows');
select set_config('sms.via_api', 'off', true);
select throws_ok($$insert into ledger_bank_lines (organization_id, account_id, import_id, booking_date, direction, amount_cents, fingerprint)
  values ((select id from ids where name = 'org'), (select id from ids where name = 'giro'), '00000000-0000-4000-8000-0000000000e1', '2026-03-02', 'in', 1, 'fp-dddddddddddddddd')$$, '42501', null, 'not without it');
select set_config('sms.via_api', 'on', true);
select throws_ok($$insert into ledger_bank_lines (organization_id, account_id, import_id, booking_date, direction, amount_cents, iban, fingerprint)
  values ((select id from ids where name = 'org'), (select id from ids where name = 'giro'), '00000000-0000-4000-8000-0000000000e1', '2026-03-02', 'in', 1, 'DE02120300000000202051', 'fp-eeeeeeeeeeeeeeee')$$, '23514', null, 'an IBAN is only stored encrypted');
select throws_ok($$insert into ledger_bank_lines (organization_id, account_id, import_id, booking_date, direction, amount_cents, fingerprint)
  values ((select id from ids where name = 'org'), (select id from ids where name = 'giro'), '00000000-0000-4000-8000-0000000000e1', '2026-03-02', 'in', 4800, 'fp-aaaaaaaaaaaaaaaa')$$, '23505', null, 'the same row twice is a duplicate');
select is((ledger_open_points((select id from ids where name = 'org')) ->> 'bank_lines_open')::int, 3, 'open rows are an open point');
select throws_ok($$update ledger_bank_lines set amount_cents = 1 where id = '00000000-0000-4000-8000-0000000000f1'$$, '42501', null, 'a row stays as the bank sent it');

-- a draft from a row, with a category
select lives_ok($$select ledger_line_draft('00000000-0000-4000-8000-0000000000f1', (select id from ids where name = 'cat'))$$, 'a row becomes a draft');
select results_eq($$select e.status, e.amount_cents, e.direction, e.text, e.entry_date from ledger_entries e join ledger_bank_lines l on l.entry_id = e.id where l.id = '00000000-0000-4000-8000-0000000000f1'$$,
  $$values ('draft'::text, 4800::bigint, 'in'::text, 'Erika Muster: Beitrag 2026 Max'::text, '2026-03-02'::date)$$, 'with date, amount, direction and text of the row');
select is((select sum(s.amount_cents)::bigint from ledger_splits s join ledger_bank_lines l on l.entry_id = s.entry_id where l.id = '00000000-0000-4000-8000-0000000000f1'), 4800::bigint, 'and one split over the amount');
select throws_ok($$select ledger_line_draft('00000000-0000-4000-8000-0000000000f1')$$, '22023', null, 'only once');

-- link to an existing booking
select save_ledger_entry(jsonb_build_object('organization_id', (select id from ids where name = 'org'), 'account_id', (select id from ids where name = 'giro'), 'entry_date', '2026-03-01',
  'direction', 'out', 'amount_cents', 1999, 'text', 'Material Baumarkt', 'splits', jsonb_build_array(jsonb_build_object('category_id', (select id from ids where name = 'cat'), 'amount_cents', 1999))), true);
select throws_ok($$select ledger_line_link('00000000-0000-4000-8000-0000000000f3', (select id from ledger_entries where text = 'Material Baumarkt'))$$, '22023', null, 'a booking with another amount does not fit');
select lives_ok($$select ledger_line_link('00000000-0000-4000-8000-0000000000f2', (select id from ledger_entries where text = 'Material Baumarkt'))$$, 'the matching booking is linked');
select lives_ok($$select ledger_line_ignore('00000000-0000-4000-8000-0000000000f3', true)$$, 'a row is ignored');
select is((ledger_open_points((select id from ids where name = 'org')) ->> 'bank_lines_open')::int, 0, 'nothing open any more');

-- deleting the draft frees its row
delete from ledger_entries where id = (select entry_id from ledger_bank_lines where id = '00000000-0000-4000-8000-0000000000f1');
select is((select entry_id from ledger_bank_lines where id = '00000000-0000-4000-8000-0000000000f1'), null, 'a deleted draft frees its row');
select is(ledger_book_balance((select id from ids where name = 'giro'), '2026-03-31'), 98001::bigint, 'book balance: 1.000 - 19,99');

select set_config('request.jwt.claims', '{"sub": "00000000-0000-4000-8000-000000000d03", "role": "authenticated", "sms": {"roles": {"test-lbi": ["fr"]}}}', true);
select is((select count(*)::int from ledger_bank_lines), 0, 'others see no rows');

select * from finish();
rollback;
