-- Feedback-Tickets (#268): jeder Zugang der Organisation darf melden (nur als er selbst), lesen und bearbeiten nur mit tickets.read/-write. Rolled back.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select plan(9);

select app.apply_config('{"slug": "test-tix", "name": "Stamm T", "groups": [{"name": "Stamm T"}],
  "roles": [{"key": "dev", "name": "Entwickler", "permissions": ["tickets.write"]},
            {"key": "fr", "name": "Führungsrunde", "permissions": ["persons.read"]}]}');
create temp table ids (name text primary key, id uuid not null);
grant select on ids to authenticated;
insert into ids select 'org', id from organizations where slug = 'test-tix';
insert into accounts (id, name, email) values ('00000000-0000-4000-8000-0000000000c1', 'Dev', 'd@example.org'), ('00000000-0000-4000-8000-0000000000c2', 'Fuchs', 'f@example.org'),
  ('00000000-0000-4000-8000-0000000000c3', 'Fremd', 'x@example.org');

set local role authenticated;
select set_config('request.jwt.claims', '{"sub": "00000000-0000-4000-8000-0000000000c2", "role": "authenticated", "sms": {"roles": {"test-tix": ["fr"]}}}', true);
select lives_ok($$insert into tickets (organization_id, kind, message, page_url) values ((select id from ids where name = 'org'), 'fehler', 'Kaputt', 'https://x/kalender')$$, 'a member reports a ticket');
select is((select reporter_name from tickets), 'Fuchs', 'the database sets the name of the reporter');
select throws_ok($$insert into tickets (organization_id, kind, message, created_by) values ((select id from ids where name = 'org'), 'wunsch', 'Hallo', '00000000-0000-4000-8000-0000000000c1')$$,
  '42501', null, 'not in the name of somebody else');
select throws_ok($$insert into tickets (organization_id, kind, message) values ((select id from ids where name = 'org'), 'fehler', '  ')$$, '23514', null, 'an empty ticket is refused');
select is((select count(*)::int from tickets), 1, 'the reporter sees its own ticket');
update tickets set status = 'erledigt';
select is((select status from tickets), 'offen', 'but does not change it');

select set_config('request.jwt.claims', '{"sub": "00000000-0000-4000-8000-0000000000c3", "role": "authenticated"}', true);
select throws_ok($$insert into tickets (organization_id, kind, message) values ((select id from ids where name = 'org'), 'fehler', 'Von draußen')$$, '42501', null, 'a stranger can not report');

select set_config('request.jwt.claims', '{"sub": "00000000-0000-4000-8000-0000000000c1", "role": "authenticated", "sms": {"roles": {"test-tix": ["dev"]}}}', true);
select is((select count(*)::int from tickets), 1, 'the developer sees the tickets');
update tickets set status = 'in_arbeit', note = 'Schaue ich an';
select is((select status from tickets), 'in_arbeit', 'and handles them');

select * from finish();
rollback;
