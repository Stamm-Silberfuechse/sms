-- SEPA creditor data per bank account (#53): stored on ledger_accounts, all four or none, only on bank accounts; public.sepa_creditors lists
-- them for everyone with fees.read (also without the Kassenbuch), nobody else. Rolled back.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select plan(9);

select app.apply_config('{"slug": "test-cred", "name": "Stamm C", "groups": [{"name": "Stamm C"}],
  "roles": [{"key": "kasse", "name": "Kassenwart", "permissions": ["ledger.write", "fees.write"]},
            {"key": "beitrag", "name": "Beiträge", "permissions": ["fees.read"]},
            {"key": "fr", "name": "Führungsrunde", "permissions": ["persons.read"]}]}');
create temp table ids (name text primary key, id uuid not null);
grant select on ids to authenticated;
insert into ids select 'org', id from organizations where slug = 'test-cred';

set local role authenticated;
select set_config('request.jwt.claims', '{"sub": "00000000-0000-4000-8000-0000000000e1", "role": "authenticated", "sms": {"roles": {"test-cred": ["kasse"]}}}', true);
select lives_ok($$insert into ledger_accounts (organization_id, name, kind, creditor_name, creditor_iban, creditor_bic, creditor_id)
  values ((select id from ids where name = 'org'), 'Girokonto', 'bank', 'Stamm C', 'DE89370400440532013000', 'COBADEFFXXX', 'DE98ZZZ09999999999')$$,
  'the treasurer stores the creditor data on a bank account');
select lives_ok($$insert into ledger_accounts (organization_id, name, kind) values ((select id from ids where name = 'org'), 'Sparkonto', 'bank')$$,
  'an account without them');
select throws_ok($$insert into ledger_accounts (organization_id, name, kind, creditor_name, creditor_iban, creditor_bic, creditor_id)
  values ((select id from ids where name = 'org'), 'Kasse', 'bar', 'Stamm C', 'DE89370400440532013000', 'COBADEFFXXX', 'DE98ZZZ09999999999')$$,
  '23514', null, 'a cash box collects nothing');
select throws_ok($$update ledger_accounts set creditor_id = '' where name = 'Girokonto'$$, '23514', null, 'all four or none');
select throws_ok($$update ledger_accounts set creditor_iban = 'DE89 3704' where name = 'Girokonto'$$, '23514', null, 'the IBAN without spaces');
select is((select array_agg(name) from sepa_creditors((select id from ids where name = 'org'))), array['Girokonto'], 'only the account with creditor data is listed');

select set_config('request.jwt.claims', '{"sub": "00000000-0000-4000-8000-0000000000e2", "role": "authenticated", "sms": {"roles": {"test-cred": ["beitrag"]}}}', true);
select is((select count(*)::int from ledger_accounts), 0, 'fee rights alone do not open the accounts');
select is((select creditor_id from sepa_creditors((select id from ids where name = 'org'))), 'DE98ZZZ09999999999', 'but list the creditor data for a direct debit');

select set_config('request.jwt.claims', '{"sub": "00000000-0000-4000-8000-0000000000e3", "role": "authenticated", "sms": {"roles": {"test-cred": ["fr"]}}}', true);
select is((select count(*)::int from sepa_creditors((select id from ids where name = 'org'))), 0, 'others get nothing');

select * from finish();
rollback;
