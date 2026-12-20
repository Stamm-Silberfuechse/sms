-- Kassenbuch, Buchungen (#303): Entwurf → gebucht, fortlaufende Beleg-Nr., Aufteilung, Festschreibung, Storno, Umbuchung, Dubletten. Rolled back.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select plan(30);

select app.apply_config('{"slug": "test-leb", "name": "Stamm B", "groups": [{"name": "Stamm B"}],
  "roles": [{"key": "kasse", "name": "Kassenwart", "permissions": ["ledger.write"]},
            {"key": "pruefer", "name": "Kassenprüfer", "permissions": ["ledger.read"]}]}');
create temp table ids (name text primary key, id uuid not null);
grant select on ids to authenticated;
insert into ids select 'org', id from organizations where slug = 'test-leb';
insert into accounts (id, name, email) values ('00000000-0000-4000-8000-0000000000e1', 'Kasse', 'k@example.org'), ('00000000-0000-4000-8000-0000000000e2', 'Prüfer', 'p@example.org');
insert into ledger_accounts (organization_id, name, kind) select id, 'Giro', 'bank' from ids where name = 'org';
insert into ledger_accounts (organization_id, name, kind) select id, 'Bar', 'bar' from ids where name = 'org';
insert into ledger_accounts (organization_id, name, kind, active) select id, 'Alt', 'bank', false from ids where name = 'org';
insert into ledger_categories (organization_id, name) select id, 'Material' from ids where name = 'org';
insert into ledger_actions (organization_id, name) select id, 'Lager A' from ids where name = 'org';
insert into ledger_actions (organization_id, name) select id, 'Lager B' from ids where name = 'org';
insert into ids select 'giro', id from ledger_accounts where name = 'Giro';
insert into ids select 'bar', id from ledger_accounts where name = 'Bar';
insert into ids select 'alt', id from ledger_accounts where name = 'Alt';
insert into ids select 'mat', id from ledger_categories where name = 'Material';
insert into ids select 'a', id from ledger_actions where name = 'Lager A';
insert into ids select 'b', id from ledger_actions where name = 'Lager B';

create function pg_temp.entry(acct text, d date, dir text, cents bigint, txt text, splits jsonb) returns jsonb language sql as $$
  select jsonb_build_object('organization_id', (select id from ids where name = 'org'), 'account_id', (select id from ids where name = acct),
    'entry_date', d, 'direction', dir, 'amount_cents', cents, 'text', txt, 'splits', splits) $$;
grant execute on function pg_temp.entry(text, date, text, bigint, text, jsonb) to authenticated;

set local role authenticated;
select set_config('request.jwt.claims', '{"sub": "00000000-0000-4000-8000-0000000000e1", "role": "authenticated", "sms": {"roles": {"test-leb": ["kasse"]}}}', true);

-- drafts
select lives_ok($$insert into ledger_entries (organization_id, account_id, entry_date, direction, amount_cents, text) values ((select id from ids where name = 'org'), (select id from ids where name = 'giro'), '2026-03-01', 'out', 1000, 'Entwurf')$$, 'a draft can be created');
select throws_ok($$insert into ledger_entries (organization_id, account_id, entry_date, direction, amount_cents, text, status, year, receipt_no) values ((select id from ids where name = 'org'), (select id from ids where name = 'giro'), '2026-03-01', 'out', 1000, 'Schummel', 'booked', 2026, 99)$$, '42501', null, 'but not directly as booked');
select throws_ok($$update ledger_entries set status = 'booked' where text = 'Entwurf'$$, '42501', null, 'and not booked by hand');
select lives_ok($$delete from ledger_entries where text = 'Entwurf'$$, 'a draft can be deleted');
select throws_ok($$insert into ledger_entries (organization_id, account_id, entry_date, direction, amount_cents, text) values ((select id from ids where name = 'org'), (select id from ids where name = 'giro'), '2026-03-01', 'out', 0, 'Null')$$, '23514', null, 'an amount must be positive');

-- booking
select throws_ok($$select save_ledger_entry(pg_temp.entry('giro', '2026-03-02', 'out', 5000, 'Zu wenig', '[{"category_id": null, "amount_cents": 4000}]'::jsonb), true)$$, '22023', null, 'the splits must add up to the total');
select throws_ok($$select save_ledger_entry(pg_temp.entry('giro', '2026-03-02', 'out', 5000, 'Ohne Zuordnung', '[{"amount_cents": 5000}]'::jsonb), true)$$, '22023', null, 'every split needs a category, action or group');
select throws_ok(format($$select save_ledger_entry(pg_temp.entry('alt', '2026-03-02', 'out', 5000, 'Altes Konto', '[{"category_id": "%s", "amount_cents": 5000}]'::jsonb), true)$$, (select id from ids where name = 'mat')), '22023', null, 'an inactive account is refused');
select is((select count(*)::int from ledger_entries), 0, 'a refused booking is rolled back completely');

select is((select (save_ledger_entry(pg_temp.entry('giro', '2026-03-02', 'out', 5000, 'Material', format('[{"category_id": "%s", "amount_cents": 5000}]', (select id from ids where name = 'mat'))::jsonb), true) ->> 'receipt_no')::int), 1, 'the first booking of the year is number 1');
select is((select (save_ledger_entry(pg_temp.entry('giro', '2026-03-03', 'out', 9000, 'Großeinkauf', format('[{"action_id": "%s", "amount_cents": 6000}, {"action_id": "%s", "amount_cents": 3000}]', (select id from ids where name = 'a'), (select id from ids where name = 'b'))::jsonb), true) ->> 'receipt_no')::int), 2, 'a split booking gets the next number');
select is((select count(*)::int from ledger_splits s join ledger_entries e on e.id = s.entry_id where e.text = 'Großeinkauf'), 2, 'with its two splits');
select is((select (save_ledger_entry(pg_temp.entry('giro', '2025-12-30', 'in', 700, 'Vorjahr', format('[{"category_id": "%s", "amount_cents": 700}]', (select id from ids where name = 'mat'))::jsonb), true) ->> 'receipt_no')::int), 1, 'numbers run per year');

-- frozen
select throws_ok($$update ledger_entries set amount_cents = 1 where text = 'Material'$$, '42501', null, 'a booked entry can not be changed');
select throws_ok($$delete from ledger_entries where text = 'Material'$$, '42501', null, 'nor deleted');
select throws_ok($$update ledger_splits set amount_cents = 1 where entry_id = (select id from ledger_entries where text = 'Material')$$, '42501', null, 'nor its splits');
select throws_ok($$select save_ledger_entry(jsonb_set(pg_temp.entry('giro', '2026-03-02', 'out', 1, 'x', '[]'::jsonb), '{id}', to_jsonb((select id from ledger_entries where text = 'Material'))))$$, '42501', null, 'saving over a booked entry is refused too');

-- a draft that is thrown away does not use up a number
select lives_ok($$select save_ledger_entry(pg_temp.entry('giro', '2026-03-04', 'out', 100, 'Verworfen', '[]'::jsonb))$$, 'a draft is saved without splits');
delete from ledger_entries where text = 'Verworfen';

-- reversal
select is((select (reverse_ledger_entry((select id from ledger_entries where text = 'Material'), 'falsch') ->> 'receipt_nos')::jsonb ->> 0)::int, 3, 'a reversal books the opposite entry with the next number');
select is((select status from ledger_entries where text = 'Material'), 'reversed', 'and marks the original');
select is((select direction || amount_cents from ledger_entries where reverses_id = (select id from ledger_entries where text = 'Material')), 'in5000', 'the reversal is the opposite');
select throws_ok($$select reverse_ledger_entry((select id from ledger_entries where text = 'Material'))$$, '22023', null, 'a reversed entry is not reversed twice');
select throws_ok($$select reverse_ledger_entry((select id from ledger_entries where reverses_id is not null))$$, '22023', null, 'and a reversal is not reversed');

-- transfer
select lives_ok($$select book_ledger_transfer((select id from ids where name = 'org'), (select id from ids where name = 'giro'), (select id from ids where name = 'bar'), '2026-03-10', 20000, 'Bargeld abgehoben')$$, 'a transfer books both sides');
select is((select sum(case direction when 'in' then amount_cents else -amount_cents end)::int from ledger_entries where kind = 'transfer'), 0, 'which leave the total unchanged');
select is((select count(*)::int from (select * from reverse_ledger_entry((select id from ledger_entries where kind = 'transfer' and direction = 'out' and status = 'booked'))) r), 1, 'reversing one side');
select is((select count(*)::int from ledger_entries where kind = 'transfer' and status = 'reversed'), 2, 'reverses both');

-- duplicates
select is((select count(*)::int from ledger_find_duplicates((select id from ids where name = 'org'), '2026-03-03', 9000, ' großeinkauf ')), 1, 'duplicates are found by date, amount and text');

-- rights
select set_config('request.jwt.claims', '{"sub": "00000000-0000-4000-8000-0000000000e2", "role": "authenticated", "sms": {"roles": {"test-leb": ["pruefer"]}}}', true);
select is((select count(*)::int from ledger_entries) > 0, true, 'the auditor reads');
select throws_ok($$select save_ledger_entry(pg_temp.entry('giro', '2026-03-05', 'out', 100, 'Heimlich', '[]'::jsonb))$$, '42501', null, 'but can not write');

select * from finish();
rollback;
