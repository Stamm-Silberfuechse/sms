-- Kassenbuch (#306): Kontostand, Verlauf und Kassensturz-Protokoll. Rolled back.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select plan(11);

select app.apply_config('{"slug": "test-lbl", "name": "Stamm S", "groups": [{"name": "Stamm S"}],
  "roles": [{"key": "kasse", "name": "Kassenwart", "permissions": ["ledger.write"]},
            {"key": "pruefer", "name": "Kassenprüfer", "permissions": ["ledger.read"]},
            {"key": "fr", "name": "Führungsrunde", "permissions": ["persons.read"]}]}');
create temp table ids (name text primary key, id uuid not null);
grant select on ids to authenticated;
insert into ids select 'org', id from organizations where slug = 'test-lbl';
insert into accounts (id, name, email) values ('00000000-0000-4000-8000-0000000000b1', 'Kasse', 'k@example.org'), ('00000000-0000-4000-8000-0000000000b2', 'Prüfer', 'p@example.org'),
  ('00000000-0000-4000-8000-0000000000b3', 'Fuchs', 'f@example.org');
insert into ledger_accounts (organization_id, name, kind, opening_cents, opening_date) select id, 'Giro', 'bank', 100000, '2026-01-01' from ids where name = 'org';
insert into ledger_accounts (organization_id, name, kind, opening_cents, opening_date) select id, 'Bar', 'bar', 5000, '2026-01-01' from ids where name = 'org';
insert into ledger_categories (organization_id, name) select id, 'Material' from ids where name = 'org';
insert into ids select 'giro', id from ledger_accounts where name = 'Giro';
insert into ids select 'bar', id from ledger_accounts where name = 'Bar';
insert into ids select 'mat', id from ledger_categories where name = 'Material';

create function pg_temp.entry(acct text, d date, dir text, cents bigint, txt text) returns jsonb language sql as $$
  select jsonb_build_object('organization_id', (select id from ids where name = 'org'), 'account_id', (select id from ids where name = acct),
    'entry_date', d, 'direction', dir, 'amount_cents', cents, 'text', txt,
    'splits', jsonb_build_array(jsonb_build_object('category_id', (select id from ids where name = 'mat'), 'amount_cents', cents))) $$;
grant execute on function pg_temp.entry(text, date, text, bigint, text) to authenticated;

set local role authenticated;
select set_config('request.jwt.claims', '{"sub": "00000000-0000-4000-8000-0000000000b1", "role": "authenticated", "sms": {"roles": {"test-lbl": ["kasse"]}}}', true);
select save_ledger_entry(pg_temp.entry('giro', '2026-02-10', 'out', 2500, 'Material'), true);
select save_ledger_entry(pg_temp.entry('giro', '2026-03-05', 'in', 10000, 'Zuschuss'), true);
select save_ledger_entry(pg_temp.entry('giro', '2026-03-06', 'out', 700, 'Entwurf zählt nicht'));
select save_ledger_entry(pg_temp.entry('bar', '2026-03-07', 'out', 1200, 'Einkauf'), true);

select is((select balance_cents from ledger_account_balances((select id from ids where name = 'org')) where account_id = (select id from ids where name = 'giro')), 107500::bigint,
  'balance = opening + income - expense (drafts do not count)');
select is((select balance_cents from ledger_account_balances((select id from ids where name = 'org'), '2026-02-28') where account_id = (select id from ids where name = 'giro')), 97500::bigint, 'as of an earlier day');
select is((select count(*)::int from ledger_account_history((select id from ids where name = 'org'), (select id from ids where name = 'giro')) where month = '2026-03-01' and balance_cents = 107500), 1, 'the history has the month-end balance');
select is((select balance_cents from ledger_account_history((select id from ids where name = 'org'), (select id from ids where name = 'giro')) where month = '2026-01-01'), 100000::bigint, 'and the opening month');

select is((select record_cash_count((select id from ids where name = 'org'), (select id from ids where name = 'bar'), '2026-03-31', 3800, '{"1000": 3, "500": 1, "100": 3}', '', 'Karl Kassenwart', 'data:image/png;base64,AAAA')) is not null, true, 'a cash count is recorded');
select is((select target_cents || '/' || actual_cents || '/' || difference_cents from ledger_cash_counts), '3800/3800/0', 'the target is the book balance, the difference is computed');
select throws_ok($$select record_cash_count((select id from ids where name = 'org'), (select id from ids where name = 'giro'), '2026-03-31', 1, '{}', '', 'x', 'x')$$, '22023', null, 'only cash boxes are counted');
select throws_ok($$update ledger_cash_counts set actual_cents = 1$$, '42501', null, 'a protocol is not changed');
select throws_ok($$delete from ledger_cash_counts$$, '42501', null, 'nor deleted');

select set_config('request.jwt.claims', '{"sub": "00000000-0000-4000-8000-0000000000b2", "role": "authenticated", "sms": {"roles": {"test-lbl": ["pruefer"]}}}', true);
select is((select count(*)::int from ledger_cash_counts), 1, 'the auditor reads the protocol');
select set_config('request.jwt.claims', '{"sub": "00000000-0000-4000-8000-0000000000b3", "role": "authenticated", "sms": {"roles": {"test-lbl": ["fr"]}}}', true);
select throws_ok($$select * from ledger_account_balances((select id from ids where name = 'org'))$$, '42501', null, 'others get no balances');

select * from finish();
rollback;
