-- Kassenbuch, Beiträge und Teilnehmergebühren (#312): Forderungen, Zahlung einer Buchung zuordnen, Lastschrift verbuchen. Rolled back.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select set_config('sms.via_api', 'on', true);  -- writes of encrypted columns as sms-api does them (#12)
select plan(14);

select app.apply_config('{"slug": "test-ldu", "name": "Stamm F", "groups": [{"name": "Stamm F"}],
  "roles": [{"key": "kasse", "name": "Kassenwart", "permissions": ["ledger.write", "fees.write"]},
            {"key": "pruefer", "name": "Kassenprüfer", "permissions": ["ledger.read"]}]}');
create temp table ids (name text primary key, id uuid not null);
grant select on ids to authenticated;
insert into ids select 'org', id from organizations where slug = 'test-ldu';
insert into accounts (id, name, email) values ('00000000-0000-4000-8000-000000000b01', 'Kasse', 'k@example.org'), ('00000000-0000-4000-8000-000000000b02', 'Prüfer', 'p@example.org');
insert into ledger_accounts (organization_id, name) select id, 'Giro' from ids where name = 'org';
insert into ledger_categories (organization_id, name) select id, 'Beiträge' from ids where name = 'org';
insert into ids select 'giro', id from ledger_accounts where name = 'Giro';
insert into ids select 'cat', id from ledger_categories where name = 'Beiträge';
insert into persons (organization_id, first_name, last_name, status) select id, 'Anna', 'Beispiel', 'active' from ids where name = 'org';
insert into persons (organization_id, first_name, last_name, status) select id, 'Ben', 'Beispiel', 'active' from ids where name = 'org';
insert into ids select 'anna', id from persons where first_name = 'Anna';
insert into ids select 'ben', id from persons where first_name = 'Ben';
insert into fee_years (organization_id, year, amount) select id, 2026, 120 from ids where name = 'org';
insert into fee_entries (organization_id, year, person_id, months) select (select id from ids where name = 'org'), 2026, id, 12 from ids where name in ('anna', 'ben');
insert into events (organization_id, title, starts_at, ends_at, registration_fee) select id, 'Pfingstlager', '2026-05-24 08:00+00', '2026-05-26 08:00+00', 25 from ids where name = 'org';
insert into ids select 'ev', id from events where title = 'Pfingstlager';
insert into registration_submissions (organization_id, event_id, contact_name, contact_email) select id, (select id from ids where name = 'ev'), 'Eltern', 'e@example.org' from ids where name = 'org';
insert into event_registrations (organization_id, event_id, submission_id, first_name, last_name, person_id)
  select (select id from ids where name = 'org'), (select id from ids where name = 'ev'), (select id from registration_submissions where organization_id = (select id from ids where name = 'org') limit 1), 'Anna', 'Beispiel', (select id from ids where name = 'anna');

create function pg_temp.entry(dir text, cents bigint, txt text) returns jsonb language sql as $$
  select jsonb_build_object('organization_id', (select id from ids where name = 'org'), 'account_id', (select id from ids where name = 'giro'),
    'entry_date', '2026-03-15', 'direction', dir, 'amount_cents', cents, 'text', txt,
    'splits', jsonb_build_array(jsonb_build_object('category_id', (select id from ids where name = 'cat'), 'amount_cents', cents))) $$;
grant execute on function pg_temp.entry(text, bigint, text) to authenticated;

set local role authenticated;
select set_config('request.jwt.claims', '{"sub": "00000000-0000-4000-8000-000000000b01", "role": "authenticated", "sms": {"roles": {"test-ldu": ["kasse"]}}}', true);
select is((select count(*)::int from ledger_dues((select id from ids where name = 'org'), 2026) where not paid), 3, 'two yearly fees and one participation fee are open');
select is((select amount_cents from ledger_dues((select id from ids where name = 'org')) where kind = 'event'), 2500::bigint, 'the event fee in cents');
select is((select amount_cents from ledger_dues((select id from ids where name = 'org')) where kind = 'fee' and person_name = 'Anna Beispiel'), 12000::bigint, 'the yearly fee in cents (12 months of 120 euros)');

select save_ledger_entry(pg_temp.entry('in', 14500, 'Überweisung Familie Beispiel'), true);
select save_ledger_entry(pg_temp.entry('out', 14500, 'Ausgabe'), true);
select throws_ok($$select assign_ledger_payment('fee', (select ref_id from ledger_dues((select id from ids where name = 'org')) where kind = 'fee' and person_name = 'Anna Beispiel'), (select id from ledger_entries where text = 'Ausgabe'))$$, '22023', null, 'only an income can pay a claim');
select lives_ok($$select assign_ledger_payment('fee', (select ref_id from ledger_dues((select id from ids where name = 'org')) where kind = 'fee' and person_name = 'Anna Beispiel'), (select id from ledger_entries where text like 'Überweisung%'))$$, 'a payment is assigned to a fee');
select lives_ok($$select assign_ledger_payment('event', (select ref_id from ledger_dues((select id from ids where name = 'org')) where kind = 'event'), (select id from ledger_entries where text like 'Überweisung%'))$$, 'and to a participation fee (one transfer pays both)');
select is((select count(*)::int from ledger_dues((select id from ids where name = 'org')) where paid and method = 'transfer' and entry_id = (select id from ledger_entries where text like 'Überweisung%')), 2, 'both are paid by that booking');
select throws_ok($$select assign_ledger_payment('fee', (select ref_id from ledger_dues((select id from ids where name = 'org')) where kind = 'fee' and person_name = 'Ben Beispiel'), (select id from ledger_entries where text like 'Überweisung%'))$$, '22023', null, 'but not more than the booking is worth');
select lives_ok($$select unassign_ledger_payment('event', (select ref_id from ledger_dues((select id from ids where name = 'org')) where kind = 'event'))$$, 'an assignment can be undone');
select is((select count(*)::int from ledger_dues((select id from ids where name = 'org')) where kind = 'event' and not paid), 1, 'the claim is open again');

-- a direct debit file arrives as one booking
reset role;
insert into sepa_runs (organization_id, year, collection_date, reference, seq_type, schema, count, total, xml)
  select id, 2026, '2026-03-20', 'Beitrag 2026', 'RCUR', 'pain.008.001.02', 1, 120, '' from ids where name = 'org';
update fee_entries set sepa_run_id = (select id from sepa_runs) where person_id = (select id from ids where name = 'ben');
set local role authenticated;
select is((book_sepa_run((select id from sepa_runs), (select id from ids where name = 'giro'), (select id from ids where name = 'cat'), '2026-03-22') ->> 'status'), 'booked', 'the debit run is booked as one income');
select is((select amount_cents from ledger_entries where text like 'Lastschrift%'), 12000::bigint, 'with the total of the run');
select is((select paid::text || method from ledger_dues((select id from ids where name = 'org')) where person_name = 'Ben Beispiel' and kind = 'fee'), 'truesepa', 'and the fee of the run is paid by it');

select set_config('request.jwt.claims', '{"sub": "00000000-0000-4000-8000-000000000b02", "role": "authenticated", "sms": {"roles": {"test-ldu": ["pruefer"]}}}', true);
select throws_ok($$select * from ledger_dues((select id from ids where name = 'org'))$$, '42501', null, 'whoever may not see fees does not get the names');

select * from finish();
rollback;
