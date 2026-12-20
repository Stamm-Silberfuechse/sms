-- Kassenbuch, Kassenbericht (#315): der Jahresbericht als JSON; Summen, Konten, Verlauf, Kategorien, Stufen, Haushaltsplan, Kassensturz, Buchungsliste. Rolled back.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select plan(15);

select app.apply_config('{"slug": "test-lrp", "name": "Stamm B", "groups": [{"name": "Stamm B"}],
  "roles": [{"key": "kasse", "name": "Kassenwart", "permissions": ["ledger.write"]}, {"key": "fr", "name": "Führungsrunde", "permissions": ["persons.read"]}]}');
create temp table ids (name text primary key, id uuid not null);
grant select on ids to authenticated;
insert into ids select 'org', id from organizations where slug = 'test-lrp';
insert into accounts (id, name, email) values ('00000000-0000-4000-8000-000000000d01', 'Kasse', 'k@example.org'), ('00000000-0000-4000-8000-000000000d02', 'Fuchs', 'f@example.org');
insert into ledger_accounts (organization_id, name, kind, opening_cents, opening_date) select id, 'Giro', 'bank', 100000, '2025-12-01' from ids where name = 'org';
insert into ledger_accounts (organization_id, name, kind, opening_cents, opening_date) select id, 'Bar', 'bar', 5000, '2026-02-01' from ids where name = 'org';
insert into ledger_categories (organization_id, name) select id, 'Material' from ids where name = 'org';
insert into ledger_categories (organization_id, name) select id, 'Zuschuss' from ids where name = 'org';
insert into groups (organization_id, name) select id, 'Pfadis' from ids where name = 'org';
insert into ids select 'giro', id from ledger_accounts where name = 'Giro';
insert into ids select 'bar', id from ledger_accounts where name = 'Bar';
insert into ids select 'mat', id from ledger_categories where name = 'Material';
insert into ids select 'zus', id from ledger_categories where name = 'Zuschuss';
insert into ids select 'pfadis', id from groups where name = 'Pfadis';
insert into ledger_budgets (organization_id, year, category_id, direction, planned_cents) select id, 2026, (select id from ids where name = 'mat'), 'out', 50000 from ids where name = 'org';

create function pg_temp.entry(d date, dir text, cents bigint, txt text, cat text, grp uuid) returns jsonb language sql as $$
  select jsonb_build_object('organization_id', (select id from ids where name = 'org'), 'account_id', (select id from ids where name = 'giro'),
    'entry_date', d, 'direction', dir, 'amount_cents', cents, 'text', txt,
    'splits', jsonb_build_array(jsonb_build_object('category_id', (select id from ids where name = cat), 'group_id', grp, 'amount_cents', cents))) $$;
grant execute on function pg_temp.entry(date, text, bigint, text, text, uuid) to authenticated;

set local role authenticated;
select set_config('request.jwt.claims', '{"sub": "00000000-0000-4000-8000-000000000d01", "role": "authenticated", "sms": {"roles": {"test-lrp": ["kasse"]}}}', true);
select save_ledger_entry(pg_temp.entry('2025-12-10', 'out', 2000, 'Vorjahr', 'mat', null), true);
select save_ledger_entry(pg_temp.entry('2026-03-01', 'out', 6000, 'Zelt', 'mat', (select id from ids where name = 'pfadis')), true);
select save_ledger_entry(pg_temp.entry('2026-03-05', 'in', 20000, 'Zuschuss Stadt', 'zus', null), true);
select book_ledger_transfer((select id from ids where name = 'org'), (select id from ids where name = 'giro'), (select id from ids where name = 'bar'), '2026-04-01', 3000, 'Bargeld');
select record_cash_count((select id from ids where name = 'org'), (select id from ids where name = 'bar'), '2026-06-30', 8000, '{"1000": 8}', '', 'Karl Kassenwart', 'data:image/png;base64,AAAA');
create temp table r as select ledger_report((select id from ids where name = 'org'), 2026) as j;
grant select on r to authenticated;

select is((select (j -> 'summary' ->> 'start_cents')::bigint from r), 98000::bigint, 'a) the start balance (the opening of the Giro less last year''s expense)');
select is((select (j -> 'summary' ->> 'end_cents')::bigint from r), 117000::bigint, 'and the end balance');
select is((select (j -> 'summary' ->> 'start_cents')::bigint + (j -> 'summary' ->> 'opened_cents')::bigint + (j -> 'summary' ->> 'income_cents')::bigint - (j -> 'summary' ->> 'expense_cents')::bigint from r),
  (select (j -> 'summary' ->> 'end_cents')::bigint from r), 'start + new accounts + income - expense = end (transfers do not change the total)');
select is((select (a ->> 'start_cents') || '/' || (a ->> 'end_cents') from r, jsonb_array_elements(j -> 'accounts') a where a ->> 'name' = 'Giro'), '98000/109000', 'b) balances of the Giro at the start and the end');
select is((select (a ->> 'start_cents') || '/' || (a ->> 'opened_cents') || '/' || (a ->> 'end_cents') from r, jsonb_array_elements(j -> 'accounts') a where a ->> 'name' = 'Bar'), '0/5000/8000', 'a cash box opened during the year');
select is((select (m ->> 'balance_cents')::bigint from r, jsonb_array_elements(j -> 'months') m where (m ->> 'month')::int = 1), 98000::bigint, 'c) the balance at the end of January');
select is((select (m ->> 'balance_cents')::bigint from r, jsonb_array_elements(j -> 'months') m where (m ->> 'month')::int = 12), 117000::bigint, 'and of December');
select is((select (c ->> 'expense_cents') || '/' || (c ->> 'prev_expense_cents') from r, jsonb_array_elements(j -> 'categories') c where c ->> 'name' = 'Material'), '6000/2000', 'e) category with last year');
select is((select (g ->> 'expense_cents') from r, jsonb_array_elements(j -> 'groups') g where g ->> 'name' = 'Pfadis'), '6000', 'f) by group');
select is((select (g ->> 'income_cents') from r, jsonb_array_elements(j -> 'groups') g where g -> 'name' = 'null'::jsonb), '20000', 'and what belongs to no group');
select is((select (b ->> 'planned_cents') || '/' || (b ->> 'actual_cents') from r, jsonb_array_elements(j -> 'budget') b), '50000/6000', 'g) plan against actual');
select is((select (k ->> 'target_cents') || '/' || (k ->> 'actual_cents') from r, jsonb_array_elements(j -> 'cash_counts') k), '8000/8000', 'i) the cash count of the year');
select is((select (j -> 'open' ->> 'no_receipt')::int from r), 2, 'and the bookings without a receipt');
select is((select jsonb_array_length(j -> 'entries') from r), 4, 'j) the list: the two bookings and both sides of the transfer');

select set_config('request.jwt.claims', '{"sub": "00000000-0000-4000-8000-000000000d02", "role": "authenticated", "sms": {"roles": {"test-lrp": ["fr"]}}}', true);
select throws_ok($$select ledger_report((select id from ids where name = 'org'), 2026)$$, '42501', null, 'others get no report');

select * from finish();
rollback;
