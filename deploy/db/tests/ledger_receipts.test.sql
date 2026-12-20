-- Kassenbuch, Belege (#304): Dateien an Buchungen. Hinzufügen jederzeit, löschen nur am Entwurf, zehn Jahre Aufbewahrung. Rolled back.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select plan(10);

select app.apply_config('{"slug": "test-lrc", "name": "Stamm R", "groups": [{"name": "Stamm R"}],
  "roles": [{"key": "kasse", "name": "Kassenwart", "permissions": ["ledger.write"]},
            {"key": "pruefer", "name": "Kassenprüfer", "permissions": ["ledger.read"]}]}');
create temp table ids (name text primary key, id uuid not null);
grant select on ids to authenticated;
insert into ids select 'org', id from organizations where slug = 'test-lrc';
insert into accounts (id, name, email) values ('00000000-0000-4000-8000-0000000000f1', 'Kasse', 'k@example.org'), ('00000000-0000-4000-8000-0000000000f2', 'Prüfer', 'p@example.org');
insert into ledger_accounts (organization_id, name) select id, 'Giro' from ids where name = 'org';
insert into ledger_categories (organization_id, name) select id, 'Material' from ids where name = 'org';
insert into ids select 'giro', id from ledger_accounts where name = 'Giro';
insert into ids select 'mat', id from ledger_categories where name = 'Material';

set local role authenticated;
select set_config('request.jwt.claims', '{"sub": "00000000-0000-4000-8000-0000000000f1", "role": "authenticated", "sms": {"roles": {"test-lrc": ["kasse"]}}}', true);
create temp table e (name text primary key, id uuid not null);
grant select on e to authenticated;
insert into e select 'draft', (save_ledger_entry(jsonb_build_object('organization_id', (select id from ids where name = 'org'), 'account_id', (select id from ids where name = 'giro'), 'entry_date', '2026-05-01', 'direction', 'out', 'amount_cents', 100, 'text', 'Entwurf', 'splits', '[]'::jsonb)) ->> 'id')::uuid;
insert into e select 'booked', (save_ledger_entry(jsonb_build_object('organization_id', (select id from ids where name = 'org'), 'account_id', (select id from ids where name = 'giro'), 'entry_date', '2026-05-02', 'direction', 'out', 'amount_cents', 200, 'text', 'Gebucht',
  'splits', jsonb_build_array(jsonb_build_object('category_id', (select id from ids where name = 'mat'), 'amount_cents', 200))), true) ->> 'id')::uuid;

select lives_ok($$insert into ledger_receipts (organization_id, entry_id, name, mime_type, size, storage_path) values ((select id from ids where name = 'org'), (select id from e where name = 'draft'), 'a.pdf', 'application/pdf', 10, 'x/a')$$, 'a receipt on a draft');
select is((select retain_until from ledger_receipts where name = 'a.pdf'), '2036-12-31'::date, 'is kept until the end of the tenth year after the booking date');
select lives_ok($$delete from ledger_receipts where name = 'a.pdf'$$, 'and can be removed again while it is a draft');
select lives_ok($$insert into ledger_receipts (organization_id, entry_id, name, mime_type, size, storage_path) values ((select id from ids where name = 'org'), (select id from e where name = 'booked'), 'b.jpg', 'image/jpeg', 10, 'x/b')$$, 'a receipt can be added to a booked entry');
select throws_ok($$delete from ledger_receipts where name = 'b.jpg'$$, '42501', null, 'but not removed');
select throws_ok($$update ledger_receipts set name = 'c.jpg' where name = 'b.jpg'$$, '42501', null, 'nor changed');
select throws_ok($$insert into ledger_receipts (organization_id, entry_id, name, mime_type, size, storage_path) values ((select id from ids where name = 'org'), (select id from e where name = 'draft'), 'x.exe', 'application/x-msdownload', 10, 'x/c')$$, '23514', null, 'only pdf and images');
select lives_ok($$insert into ledger_receipts (organization_id, entry_id, name, mime_type, size, storage_path) values ((select id from ids where name = 'org'), (select id from e where name = 'draft'), 'd.png', 'image/png', 10, 'x/d')$$, 'a second receipt');
select lives_ok($$delete from ledger_entries where text = 'Entwurf'$$, 'deleting the draft takes its receipts along');

select set_config('request.jwt.claims', '{"sub": "00000000-0000-4000-8000-0000000000f2", "role": "authenticated", "sms": {"roles": {"test-lrc": ["pruefer"]}}}', true);
select is((select count(*)::int from ledger_receipts), 1, 'the auditor sees the receipt of the booked entry');

select * from finish();
rollback;
