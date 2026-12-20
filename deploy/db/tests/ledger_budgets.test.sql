-- Kassenbuch, Haushaltsplan (#309): Soll je Kategorie und Stufe, Ist aus den Buchungen, Sperre im abgeschlossenen Jahr, Vorjahr übernehmen. Rolled back.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select plan(10);

select app.apply_config('{"slug": "test-lbu", "name": "Stamm P", "groups": [{"name": "Stamm P"}],
  "roles": [{"key": "kasse", "name": "Kassenwart", "permissions": ["ledger.write"]}, {"key": "pruefer", "name": "Kassenprüfer", "permissions": ["ledger.read"]}, {"key": "fr", "name": "Führungsrunde", "permissions": ["persons.read"]}]}');
create temp table ids (name text primary key, id uuid not null);
grant select on ids to authenticated;
insert into ids select 'org', id from organizations where slug = 'test-lbu';
insert into accounts (id, name, email) values ('00000000-0000-4000-8000-0000000000e1', 'Kasse', 'k@example.org'), ('00000000-0000-4000-8000-0000000000e2', 'Prüfer', 'p@example.org'), ('00000000-0000-4000-8000-0000000000e3', 'Fuchs', 'f@example.org');
insert into ledger_accounts (organization_id, name) select id, 'Giro' from ids where name = 'org';
insert into ledger_categories (organization_id, name) select id, 'Material' from ids where name = 'org';
insert into groups (organization_id, name) select id, 'Pfadis' from ids where name = 'org';
insert into ids select 'giro', id from ledger_accounts where name = 'Giro';
insert into ids select 'mat', id from ledger_categories where name = 'Material';
insert into ids select 'pfadis', id from groups where name = 'Pfadis';

create function pg_temp.entry(d date, cents bigint, txt text, grp uuid) returns jsonb language sql as $$
  select jsonb_build_object('organization_id', (select id from ids where name = 'org'), 'account_id', (select id from ids where name = 'giro'),
    'entry_date', d, 'direction', 'out', 'amount_cents', cents, 'text', txt,
    'splits', jsonb_build_array(jsonb_build_object('category_id', (select id from ids where name = 'mat'), 'group_id', grp, 'amount_cents', cents))) $$;
grant execute on function pg_temp.entry(date, bigint, text, uuid) to authenticated;

set local role authenticated;
select set_config('request.jwt.claims', '{"sub": "00000000-0000-4000-8000-0000000000e1", "role": "authenticated", "sms": {"roles": {"test-lbu": ["kasse"]}}}', true);
select lives_ok($$insert into ledger_budgets (organization_id, year, category_id, direction, planned_cents) values ((select id from ids where name = 'org'), 2025, (select id from ids where name = 'mat'), 'out', 50000)$$, 'a plan line for a category');
select lives_ok($$insert into ledger_budgets (organization_id, year, category_id, group_id, direction, planned_cents) values ((select id from ids where name = 'org'), 2025, (select id from ids where name = 'mat'), (select id from ids where name = 'pfadis'), 'out', 20000)$$, 'and for a group within it');
select throws_ok($$insert into ledger_budgets (organization_id, year, category_id, direction, planned_cents) values ((select id from ids where name = 'org'), 2025, (select id from ids where name = 'mat'), 'out', 1)$$, '23505', null, 'a line exists only once (also without a group)');

select save_ledger_entry(pg_temp.entry('2025-03-01', 12000, 'Material Pfadis', (select id from ids where name = 'pfadis')), true);
select save_ledger_entry(pg_temp.entry('2025-04-01', 8000, 'Material allgemein', null), true);
select save_ledger_entry(pg_temp.entry('2026-01-05', 999, 'Nächstes Jahr', null), true);

select is((select sum(actual_cents) from ledger_budget_actuals((select id from ids where name = 'org'), 2025) where direction = 'out'), 20000::numeric, 'actuals of the year (not of the next one)');
select is((select actual_cents from ledger_budget_actuals((select id from ids where name = 'org'), 2025) where group_id = (select id from ids where name = 'pfadis')), 12000::bigint, 'and per group');

select is(copy_ledger_budget((select id from ids where name = 'org'), 2025, 2026), 2, 'the plan is taken over into the next year');
select is(copy_ledger_budget((select id from ids where name = 'org'), 2025, 2026), 0, 'a second time adds nothing');

select close_ledger_year((select id from ids where name = 'org'), 2025);
select throws_ok($$update ledger_budgets set planned_cents = 1 where year = 2025$$, '42501', null, 'the plan of a closed year is locked');
select throws_ok($$delete from ledger_budgets where year = 2025$$, '42501', null, 'also against deleting');

select set_config('request.jwt.claims', '{"sub": "00000000-0000-4000-8000-0000000000e2", "role": "authenticated", "sms": {"roles": {"test-lbu": ["pruefer"]}}}', true);
select is((select count(*)::int from ledger_budgets where year = 2025), 2, 'the auditor reads the plan');

select * from finish();
rollback;
