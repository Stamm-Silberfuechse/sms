-- Kassenbuch, Offene Punkte (#307). Rolled back.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select plan(6);

select app.apply_config('{"slug": "test-lop", "name": "Stamm O", "groups": [{"name": "Stamm O"}],
  "roles": [{"key": "kasse", "name": "Kassenwart", "permissions": ["ledger.write"]}, {"key": "fr", "name": "Führungsrunde", "permissions": ["persons.read"]}]}');
update organizations set settings = '{"ledger": {"approval_limit_cents": 10000}}' where slug = 'test-lop';
create temp table ids (name text primary key, id uuid not null);
grant select on ids to authenticated;
insert into ids select 'org', id from organizations where slug = 'test-lop';
insert into accounts (id, name, email) values ('00000000-0000-4000-8000-0000000000c1', 'Kasse', 'k@example.org'), ('00000000-0000-4000-8000-0000000000c2', 'Fuchs', 'f@example.org');
insert into ledger_accounts (organization_id, name) select id, 'Giro' from ids where name = 'org';
insert into ledger_accounts (organization_id, name, kind) select id, 'Bar', 'bar' from ids where name = 'org';
insert into ledger_categories (organization_id, name) select id, 'Material' from ids where name = 'org';
insert into ids select 'giro', id from ledger_accounts where name = 'Giro';
insert into ids select 'bar', id from ledger_accounts where name = 'Bar';
insert into ids select 'mat', id from ledger_categories where name = 'Material';
create function pg_temp.entry(cents bigint, txt text) returns jsonb language sql as $$
  select jsonb_build_object('organization_id', (select id from ids where name = 'org'), 'account_id', (select id from ids where name = 'giro'),
    'entry_date', '2026-05-01', 'direction', 'out', 'amount_cents', cents, 'text', txt,
    'splits', jsonb_build_array(jsonb_build_object('category_id', (select id from ids where name = 'mat'), 'amount_cents', cents))) $$;
grant execute on function pg_temp.entry(bigint, text) to authenticated;

set local role authenticated;
select set_config('request.jwt.claims', '{"sub": "00000000-0000-4000-8000-0000000000c1", "role": "authenticated", "sms": {"roles": {"test-lop": ["kasse"]}}}', true);
select is(ledger_open_points((select id from ids where name = 'org')), '{"drafts": 0, "no_receipt": 0, "pending_approval": 0, "templates_due": 0, "claims_open": 0, "statements_unreconciled": 0, "bank_lines_open": 0}'::jsonb, 'nothing open at the start');
select save_ledger_entry(pg_temp.entry(500, 'Ohne Beleg 1'), true);
select save_ledger_entry(pg_temp.entry(600, 'Ohne Beleg 2'), true);
select save_ledger_entry(pg_temp.entry(700, 'Mit Beleg'), true);
insert into ledger_receipts (organization_id, entry_id, name, mime_type, size, storage_path)
  select (select id from ids where name = 'org'), id, 'a.pdf', 'application/pdf', 1, 'x/a' from ledger_entries where text = 'Mit Beleg';
select save_ledger_entry(pg_temp.entry(20000, 'Groß'), true);
select save_ledger_entry(pg_temp.entry(100, 'Entwurf'));
select book_ledger_transfer((select id from ids where name = 'org'), (select id from ids where name = 'giro'), (select id from ids where name = 'bar'), '2026-05-02', 1000, 'Umbuchung');
select reverse_ledger_entry((select id from ledger_entries where text = 'Ohne Beleg 2'));

select is((ledger_open_points((select id from ids where name = 'org')) ->> 'no_receipt')::int, 1, 'only booked entries without a receipt count (not transfers, reversals, reversed originals)');
select is((ledger_open_points((select id from ids where name = 'org')) ->> 'pending_approval')::int, 1, 'bookings waiting for approval');
select is((ledger_open_points((select id from ids where name = 'org')) ->> 'drafts')::int, 1, 'and drafts');

select set_config('request.jwt.claims', '{"sub": "00000000-0000-4000-8000-0000000000c2", "role": "authenticated", "sms": {"roles": {"test-lop": ["fr"]}}}', true);
select throws_ok($$select ledger_open_points((select id from ids where name = 'org'))$$, '42501', null, 'others get nothing');
select is((select count(*)::int from ledger_entries), 0, 'and see no entries');

select * from finish();
rollback;
