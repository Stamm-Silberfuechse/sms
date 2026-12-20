-- Kassenbuch, Vorlagen (#310): wiederkehrende Buchungen erzeugen Entwürfe, nie Buchungen. Rolled back.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select plan(13);

select is(app.ledger_next_due('2026-01-31', 'monthly', 31), '2026-02-28'::date, 'monthly: the 31st falls on the last day of a short month');
select is(app.ledger_next_due('2026-02-28', 'monthly', 31), '2026-03-31'::date, 'and goes back to the 31st');
select is(app.ledger_next_due('2026-03-15', 'quarterly', 15), '2026-06-15'::date, 'quarterly');
select is(app.ledger_next_due('2026-03-15', 'yearly', 15), '2027-03-15'::date, 'yearly');
select is(app.ledger_next_due('2024-02-29', 'yearly', 29), '2025-02-28'::date, 'a leap day falls on the 28th in other years');

select app.apply_config('{"slug": "test-ltp", "name": "Stamm V", "groups": [{"name": "Stamm V"}],
  "roles": [{"key": "kasse", "name": "Kassenwart", "permissions": ["ledger.write"]}, {"key": "fr", "name": "Führungsrunde", "permissions": ["persons.read"]}]}');
create temp table ids (name text primary key, id uuid not null);
grant select on ids to authenticated;
insert into ids select 'org', id from organizations where slug = 'test-ltp';
insert into accounts (id, name, email) values ('00000000-0000-4000-8000-0000000000f1', 'Kasse', 'k@example.org'), ('00000000-0000-4000-8000-0000000000f2', 'Fuchs', 'f@example.org');
insert into ledger_accounts (organization_id, name) select id, 'Giro' from ids where name = 'org';
insert into ledger_categories (organization_id, name) select id, 'Versicherung' from ids where name = 'org';
insert into ids select 'giro', id from ledger_accounts where name = 'Giro';
insert into ids select 'ver', id from ledger_categories where name = 'Versicherung';

set local role authenticated;
select set_config('request.jwt.claims', '{"sub": "00000000-0000-4000-8000-0000000000f1", "role": "authenticated", "sms": {"roles": {"test-ltp": ["kasse"]}}}', true);
insert into ledger_templates (organization_id, name, account_id, direction, amount_cents, text, category_id, period, anchor_day, next_due)
  select (select id from ids where name = 'org'), 'Versicherung', (select id from ids where name = 'giro'), 'out', 12000, 'Haftpflicht', (select id from ids where name = 'ver'), 'monthly', 1, (current_date - interval '2 months 3 days')::date;
insert into ledger_templates (organization_id, name, account_id, direction, amount_cents, text, category_id, period, anchor_day, next_due, active)
  select (select id from ids where name = 'org'), 'Ruhend', (select id from ids where name = 'giro'), 'out', 500, 'Pausiert', (select id from ids where name = 'ver'), 'monthly', 1, (current_date - interval '1 month')::date, false;
insert into ledger_templates (organization_id, name, account_id, direction, amount_cents, text, category_id, period, anchor_day, next_due)
  select (select id from ids where name = 'org'), 'Später', (select id from ids where name = 'giro'), 'out', 700, 'Noch nicht fällig', (select id from ids where name = 'ver'), 'yearly', 1, (current_date + interval '10 days')::date;

select is((ledger_open_points((select id from ids where name = 'org')) ->> 'templates_due')::int, 1, 'the dashboard counts due templates (not paused, not in the future)');
select ok(generate_ledger_drafts((select id from ids where name = 'org')) >= 2, 'a missed period is caught up: a draft for each due date');
select is((select count(*)::int from ledger_entries where status = 'draft' and text = 'Haftpflicht'), (select count(*)::int from ledger_entries where text = 'Haftpflicht'), 'they are drafts, nothing is booked');
select is((select count(*)::int from ledger_entries where text in ('Pausiert', 'Noch nicht fällig')), 0, 'a paused or future template creates nothing');
select ok((select min(s.amount_cents) = 12000 and bool_and(s.category_id is not null) from ledger_splits s join ledger_entries e on e.id = s.entry_id where e.text = 'Haftpflicht'), 'with the assignment of the template');
select ok((select next_due > current_date from ledger_templates where name = 'Versicherung'), 'the template moved on');
select is(generate_ledger_drafts((select id from ids where name = 'org')), 0, 'a second run creates nothing more');

select set_config('request.jwt.claims', '{"sub": "00000000-0000-4000-8000-0000000000f2", "role": "authenticated", "sms": {"roles": {"test-ltp": ["fr"]}}}', true);
select throws_ok($$select generate_ledger_drafts((select id from ids where name = 'org'))$$, '42501', null, 'others can not generate');

select * from finish();
rollback;
