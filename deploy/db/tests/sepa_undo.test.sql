-- Lastschrift zurücknehmen (#14): bis 7 Tage löschen, danach nur stornieren mit Grund, verbuchte gar nicht. Rolled back.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select plan(12);

select app.apply_config('{"slug": "test-sud", "name": "Stamm S",
  "roles": [{"key": "kasse", "name": "Kassenwart", "permissions": ["ledger.write", "fees.write"]},
            {"key": "leser", "name": "Lesen", "permissions": ["fees.read"]}]}');
create temp table ids (name text primary key, id uuid not null);
grant select on ids to authenticated;
insert into ids select 'org', id from organizations where slug = 'test-sud';
create function pg_temp.id(n text) returns uuid language sql stable as $$ select id from ids where name = n $$;
create function pg_temp.as_login(roles text) returns void language sql as $$
  select set_config('request.jwt.claims', format('{"sub": "00000000-0000-4000-8000-000000000c01", "role": "authenticated", "sms": {"roles": {"test-sud": %s}}}', roles), true) $$;
insert into accounts (id, name) values ('00000000-0000-4000-8000-000000000c01', 'Kasse');
insert into ledger_accounts (organization_id, name) values (pg_temp.id('org'), 'Giro');
insert into ledger_categories (organization_id, name) values (pg_temp.id('org'), 'Beiträge');
insert into persons (organization_id, first_name, last_name) values (pg_temp.id('org'), 'Anna', 'S'), (pg_temp.id('org'), 'Ben', 'S'), (pg_temp.id('org'), 'Cleo', 'S');
insert into ids select first_name, id from persons where organization_id = pg_temp.id('org');
insert into fee_years (organization_id, year, amount) values (pg_temp.id('org'), 2026, 120);
insert into fee_entries (organization_id, year, person_id, months) select organization_id, 2026, id, 12 from persons where organization_id = pg_temp.id('org');
-- three runs: fresh, old, old and booked
with r as (insert into sepa_runs (organization_id, year, collection_date, reference, seq_type, schema, count, total, xml, created_at) values
  (pg_temp.id('org'), 2026, current_date, 'neu', 'RCUR', 'pain.008.001.02', 1, 120, '', now() - interval '2 days'),
  (pg_temp.id('org'), 2026, current_date, 'alt', 'RCUR', 'pain.008.001.02', 1, 120, '', now() - interval '20 days'),
  (pg_temp.id('org'), 2026, current_date, 'gebucht', 'RCUR', 'pain.008.001.02', 1, 120, '', now() - interval '20 days') returning reference, id)
insert into ids select reference, id from r;
update fee_entries f set sepa_run_id = pg_temp.id(case p.first_name when 'Anna' then 'neu' when 'Ben' then 'alt' else 'gebucht' end), collected_at = now()
  from persons p where p.id = f.person_id and p.organization_id = pg_temp.id('org');

set local role authenticated;
select pg_temp.as_login('["kasse"]');
select is(book_sepa_run(pg_temp.id('gebucht'), (select id from ledger_accounts where name = 'Giro'), (select id from ledger_categories where name = 'Beiträge'), current_date) ->> 'status',
  'booked', 'one run is booked in the ledger');

select pg_temp.as_login('["leser"]');
select throws_ok($$select sepa_run_undo(pg_temp.id('neu'))$$, '42501', null, 'without fees.write nothing can be undone');

select pg_temp.as_login('["kasse"]');
select is(sepa_run_undo(pg_temp.id('neu')) ->> 'how', 'deleted', 'a run of 2 days is deleted');
select is((select count(*)::int from sepa_runs where id = pg_temp.id('neu')), 0, 'it is gone');
select is((select count(*)::int from fee_entries where person_id = pg_temp.id('Anna') and sepa_run_id is null and collected_at is null), 1, 'and its fee is open again');

select throws_ok($$select sepa_run_undo(pg_temp.id('alt'))$$, '22023', null, 'a run of 20 days needs a reason');
select is(sepa_run_undo(pg_temp.id('alt'), 'Bank hat die Datei abgelehnt') ->> 'how', 'cancelled', 'with a reason it is cancelled');
select is((select cancel_note || ' / ' || (cancelled_by = '00000000-0000-4000-8000-000000000c01')::text from sepa_runs where id = pg_temp.id('alt')),
  'Bank hat die Datei abgelehnt / true', 'the run stays, with who and why');
select is((select count(*)::int from fee_entries where person_id = pg_temp.id('Ben') and sepa_run_id is null), 1, 'its fee is open again too');
select throws_ok($$select sepa_run_undo(pg_temp.id('alt'), 'noch mal')$$, '22023', null, 'a cancelled run cannot be undone twice');
select throws_ok($$select book_sepa_run(pg_temp.id('alt'), (select id from ledger_accounts where name = 'Giro'), (select id from ledger_categories where name = 'Beiträge'), current_date)$$,
  null, null, 'nor booked');

select throws_ok($$select sepa_run_undo(pg_temp.id('gebucht'), 'Versehen')$$, '22023', null, 'a booked run is refused (cancel the booking first)');

select * from finish();
rollback;
