-- Kassenbuch, Vier-Augen-Freigabe und Jahresabschluss (#305). Rolled back.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select plan(25);

select app.apply_config('{"slug": "test-lap", "name": "Stamm F", "groups": [{"name": "Stamm F"}],
  "roles": [{"key": "kasse", "name": "Kassenwart", "permissions": ["ledger.write"]},
            {"key": "stafue", "name": "Stammesführung", "permissions": ["ledger.approve"]},
            {"key": "both", "name": "Beides", "permissions": ["ledger.write", "ledger.approve"]}]}');
update organizations set settings = jsonb_set(coalesce(settings, '{}'), '{ledger}', '{"approval_limit_cents": 10000}') where slug = 'test-lap';
create temp table ids (name text primary key, id uuid not null);
grant select on ids to authenticated;
insert into ids select 'org', id from organizations where slug = 'test-lap';
insert into accounts (id, name, email) values ('00000000-0000-4000-8000-0000000000a1', 'Kasse', 'k@example.org'), ('00000000-0000-4000-8000-0000000000a2', 'Stafue', 's@example.org'),
  ('00000000-0000-4000-8000-0000000000a3', 'Beides', 'b@example.org');
insert into ledger_accounts (organization_id, name) select id, 'Giro' from ids where name = 'org';
insert into ledger_accounts (organization_id, name) select id, 'Bar' from ids where name = 'org';
insert into ledger_categories (organization_id, name) select id, 'Material' from ids where name = 'org';
insert into ids select 'giro', id from ledger_accounts where name = 'Giro';
insert into ids select 'bar', id from ledger_accounts where name = 'Bar';
insert into ids select 'mat', id from ledger_categories where name = 'Material';

create function pg_temp.entry(d date, cents bigint, txt text, parts int default 1) returns jsonb language sql as $$
  select jsonb_build_object('organization_id', (select id from ids where name = 'org'), 'account_id', (select id from ids where name = 'giro'),
    'entry_date', d, 'direction', 'out', 'amount_cents', cents, 'text', txt,
    'splits', (select jsonb_agg(jsonb_build_object('category_id', (select id from ids where name = 'mat'), 'amount_cents', cents / parts)) from generate_series(1, parts))) $$;
grant execute on function pg_temp.entry(date, bigint, text, int) to authenticated;

set local role authenticated;
select set_config('request.jwt.claims', '{"sub": "00000000-0000-4000-8000-0000000000a1", "role": "authenticated", "sms": {"roles": {"test-lap": ["kasse"]}}}', true);

select is(save_ledger_entry(pg_temp.entry('2026-04-01', 9999, 'Klein'), true) ->> 'status', 'booked', 'below the limit it is booked at once');
select is(save_ledger_entry(pg_temp.entry('2026-04-02', 10000, 'Groß'), true) ->> 'status', 'pending', 'from the limit it waits for approval');
select is((select receipt_no from ledger_entries where text = 'Groß'), null, 'and has no receipt number yet');
select is(save_ledger_entry(pg_temp.entry('2026-04-03', 12000, 'Geteilt', 4), true) ->> 'status', 'pending', 'splitting does not get around the limit');
select throws_ok($$update ledger_entries set text = 'Anders' where text = 'Groß'$$, '42501', null, 'a pending entry can not be changed');
select throws_ok($$select approve_ledger_entry((select id from ledger_entries where text = 'Groß'))$$, '42501', null, 'the treasurer can not approve');
select is((select (book_ledger_transfer((select id from ids where name = 'org'), (select id from ids where name = 'giro'), (select id from ids where name = 'bar'), '2026-04-04', 50000, 'Abhebung') ->> 'out')::int > 0), true, 'a transfer is not held back');

-- the second person
select set_config('request.jwt.claims', '{"sub": "00000000-0000-4000-8000-0000000000a2", "role": "authenticated", "sms": {"roles": {"test-lap": ["stafue"]}}}', true);
select is((select count(*)::int from ledger_entries where status = 'pending'), 2, 'the Stammesführung sees what waits');
select is(approve_ledger_entry((select id from ledger_entries where text = 'Groß')) > 0, true, 'and approves it: it is booked with a number');
select is((select approved_by from ledger_entries where text = 'Groß'), '00000000-0000-4000-8000-0000000000a2'::uuid, 'the approver is kept');
select lives_ok($$select reject_ledger_entry((select id from ledger_entries where text = 'Geteilt'), 'Beleg fehlt')$$, 'or sends one back');
select is((select status || ':' || reject_note from ledger_entries where text = 'Geteilt'), 'draft:Beleg fehlt', 'to the draft, with the note');

-- the same person can not do both
select set_config('request.jwt.claims', '{"sub": "00000000-0000-4000-8000-0000000000a3", "role": "authenticated", "sms": {"roles": {"test-lap": ["both"]}}}', true);
select is(save_ledger_entry(pg_temp.entry('2026-04-05', 20000, 'Selbst'), true) ->> 'status', 'pending', 'someone with both rights also has to wait');
select throws_ok($$select approve_ledger_entry((select id from ledger_entries where text = 'Selbst'))$$, '42501', null, 'and can not approve it themselves');
select lives_ok($$select reject_ledger_entry((select id from ledger_entries where text = 'Selbst'))$$, 'but can withdraw it');
select is((select status || ':' || reject_note from ledger_entries where text = 'Selbst'), 'draft:', 'back to a draft without a note');

-- closing a year
select set_config('request.jwt.claims', '{"sub": "00000000-0000-4000-8000-0000000000a1", "role": "authenticated", "sms": {"roles": {"test-lap": ["kasse"]}}}', true);
select is(save_ledger_entry(pg_temp.entry('2025-06-01', 500, 'Altjahr'), true) ->> 'status', 'booked', 'an entry of last year');
select lives_ok($$select save_ledger_entry(pg_temp.entry('2025-06-02', 500, 'Entwurf Altjahr'))$$, 'and a draft');
select throws_ok($$select close_ledger_year((select id from ids where name = 'org'), 2025)$$, '22023', null, 'a year with a draft can not be closed');
delete from ledger_entries where text = 'Entwurf Altjahr';
select lives_ok($$select close_ledger_year((select id from ids where name = 'org'), 2025, 'Kassenprüfung')$$, 'without drafts it can');
select throws_ok($$select save_ledger_entry(pg_temp.entry('2025-07-01', 100, 'Zu spät'))$$, '42501', null, 'nothing can be created in a closed year');
select is((select (reverse_ledger_entry((select id from ledger_entries where text = 'Altjahr')) ->> 'receipt_nos')::jsonb ->> 0)::int > 0, true, 'a reversal of an old entry is booked in the open year');

-- reopening
select throws_ok($$select reopen_ledger_year((select id from ids where name = 'org'), 2025, 'Fehler')$$, '42501', null, 'the treasurer can not reopen a year');
select set_config('request.jwt.claims', '{"sub": "00000000-0000-4000-8000-0000000000a2", "role": "authenticated", "sms": {"roles": {"test-lap": ["stafue"]}}}', true);
select throws_ok($$select reopen_ledger_year((select id from ids where name = 'org'), 2025, '  ')$$, '22023', null, 'and a reason is needed');
select lives_ok($$select reopen_ledger_year((select id from ids where name = 'org'), 2025, 'Beleg nachgetragen')$$, 'the Stammesführung reopens it');

select * from finish();
rollback;
