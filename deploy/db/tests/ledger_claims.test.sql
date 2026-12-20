-- Kassenbuch, Auslagenerstattung (#311): einreichen, prüfen, genehmigen, erstatten (Buchung mit Beleg), ablehnen, zurückziehen. Rolled back.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select plan(22);

select app.apply_config('{"slug": "test-lcl", "name": "Stamm E", "groups": [{"name": "Stamm E"}],
  "roles": [{"key": "kasse", "name": "Kassenwart", "permissions": ["ledger.write"]},
            {"key": "stafue", "name": "Stammesführung", "permissions": ["ledger.approve"]},
            {"key": "helper", "name": "Helfer", "permissions": ["ledger.submit"]},
            {"key": "fr", "name": "Führungsrunde", "permissions": ["persons.read"]}]}');
update organizations set settings = '{"ledger": {"approval_limit_cents": 100000}}' where slug = 'test-lcl';
create temp table ids (name text primary key, id uuid not null);
grant select on ids to authenticated;
insert into ids select 'org', id from organizations where slug = 'test-lcl';
insert into accounts (id, name, email) values ('00000000-0000-4000-8000-000000000a01', 'Kasse', 'k@example.org'), ('00000000-0000-4000-8000-000000000a02', 'Stafue', 's@example.org'),
  ('00000000-0000-4000-8000-000000000a03', 'Helfer Eins', 'h1@example.org'), ('00000000-0000-4000-8000-000000000a04', 'Helfer Zwei', 'h2@example.org'), ('00000000-0000-4000-8000-000000000a05', 'Fuchs', 'f@example.org');
insert into ledger_accounts (organization_id, name) select id, 'Bar' from ids where name = 'org';
insert into ledger_categories (organization_id, name) select id, 'Material' from ids where name = 'org';
insert into ids select 'bar', id from ledger_accounts where name = 'Bar';
insert into ids select 'mat', id from ledger_categories where name = 'Material';

set local role authenticated;
select set_config('request.jwt.claims', '{"sub": "00000000-0000-4000-8000-000000000a03", "role": "authenticated", "sms": {"roles": {"test-lcl": ["helper"]}}}', true);
select lives_ok($$insert into ledger_claims (organization_id, title, amount_cents, expense_date) values ((select id from ids where name = 'org'), 'Zeltheringe', 4500, '2026-11-01')$$, 'a helper hands in a claim');
select is((select claimant_name from ledger_claims), 'Helfer Eins', 'the database sets the name of the claimant');
select throws_ok($$insert into ledger_claims (organization_id, title, amount_cents, expense_date, created_by) values ((select id from ids where name = 'org'), 'Fremd', 100, '2026-11-01', '00000000-0000-4000-8000-000000000a04')$$, '42501', null, 'but not in the name of someone else');
select throws_ok($$update ledger_claims set status = 'paid'$$, '42501', null, 'the status can not be changed by hand');
insert into ledger_receipts (organization_id, claim_id, name, mime_type, size, storage_path)
  select (select id from ids where name = 'org'), id, 'quittung.pdf', 'application/pdf', 5, 'x/q' from ledger_claims where title = 'Zeltheringe';
select is((select count(*)::int from ledger_receipts), 1, 'the claimant attaches a receipt and sees it');
select is((claim_options((select id from ids where name = 'org')) -> 'categories' -> 0 ->> 'name'), 'Material', 'the form offers the categories');

select set_config('request.jwt.claims', '{"sub": "00000000-0000-4000-8000-000000000a04", "role": "authenticated", "sms": {"roles": {"test-lcl": ["helper"]}}}', true);
select is((select count(*)::int from ledger_claims) + (select count(*)::int from ledger_receipts), 0, 'another helper sees nothing of it');

select set_config('request.jwt.claims', '{"sub": "00000000-0000-4000-8000-000000000a05", "role": "authenticated", "sms": {"roles": {"test-lcl": ["fr"]}}}', true);
select throws_ok($$insert into ledger_claims (organization_id, title, amount_cents, expense_date) values ((select id from ids where name = 'org'), 'Unbefugt', 100, '2026-11-01')$$, '42501', null, 'without the right nobody hands in');

-- the treasury
select set_config('request.jwt.claims', '{"sub": "00000000-0000-4000-8000-000000000a01", "role": "authenticated", "sms": {"roles": {"test-lcl": ["kasse"]}}}', true);
select is((select count(*)::int from ledger_claims), 1, 'the treasurer sees all claims');
select throws_ok($$select approve_ledger_claim((select id from ledger_claims))$$, '42501', null, 'the treasurer can not approve (that needs ledger.approve)');
select throws_ok($$select pay_ledger_claim((select id from ledger_claims), (select id from ids where name = 'bar'), '2026-11-10')$$, '22023', null, 'and approved before it is paid');
select lives_ok($$select check_ledger_claim((select id from ledger_claims), (select id from ids where name = 'mat'))$$, 'the treasurer checks it and assigns the category');
select throws_ok($$select approve_ledger_claim((select id from ledger_claims))$$, '42501', null, 'the treasurer does not approve');

select set_config('request.jwt.claims', '{"sub": "00000000-0000-4000-8000-000000000a02", "role": "authenticated", "sms": {"roles": {"test-lcl": ["stafue"]}}}', true);
select lives_ok($$select approve_ledger_claim((select id from ledger_claims))$$, 'the Stammesführung approves');

select set_config('request.jwt.claims', '{"sub": "00000000-0000-4000-8000-000000000a01", "role": "authenticated", "sms": {"roles": {"test-lcl": ["kasse"]}}}', true);
select is(pay_ledger_claim((select id from ledger_claims), (select id from ids where name = 'bar'), '2026-11-10') ->> 'status', 'booked', 'paying books the reimbursement');
select is((select e.text || '|' || e.amount_cents || '|' || e.direction from ledger_entries e join ledger_claims c on c.entry_id = e.id), 'Erstattung: Zeltheringe (Helfer Eins)|4500|out', 'as an expense with the claimant''s name');
select is((select count(*)::int from ledger_receipts r join ledger_entries e on e.id = r.entry_id where r.claim_id is null and e.text like 'Erstattung%'), 1, 'and the receipt belongs to the booking now');
select is((select status from ledger_claims), 'paid', 'the claim is paid');

-- a claim of the treasurer
select lives_ok($$insert into ledger_claims (organization_id, title, amount_cents, expense_date) values ((select id from ids where name = 'org'), 'Eigene Auslage', 2000, '2026-11-02')$$, 'the treasurer hands in a claim too');
select throws_ok($$select check_ledger_claim((select id from ledger_claims where title = 'Eigene Auslage'))$$, '42501', null, 'but does not check it');
select set_config('request.jwt.claims', '{"sub": "00000000-0000-4000-8000-000000000a02", "role": "authenticated", "sms": {"roles": {"test-lcl": ["stafue"]}}}', true);
select lives_ok($$select reject_ledger_claim((select id from ledger_claims where title = 'Eigene Auslage'), 'Kein Beleg')$$, 'another person rejects it with a reason');
select is((select status || ':' || status_note from ledger_claims where title = 'Eigene Auslage'), 'rejected:Kein Beleg', 'which the claimant can read');

select * from finish();
rollback;
