-- Ehemalige verlieren nach der Karenzzeit den Zugriff (#247)
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select plan(5);

select app.apply_config('{"slug": "test-f", "name": "Stamm F", "roles": [], "group_kinds": [{"key": "sippe", "name": "Sippe"}], "groups": [{"name": "Stamm F"}]}');
create temp table ids (name text primary key, id uuid not null);
grant select on ids to authenticated;
insert into ids select 'org', id from organizations where slug = 'test-f';
insert into accounts (id, email) values
  ('00000000-0000-4000-8000-0000000000d1', 'aktiv@example.org'), ('00000000-0000-4000-8000-0000000000d2', 'alt@example.org'),
  ('00000000-0000-4000-8000-0000000000d3', 'neu@example.org');
insert into persons (organization_id, first_name, last_name, account_id, status, member_until)
  select id, 'Aktiv', 'Mitglied', '00000000-0000-4000-8000-0000000000d1'::uuid, 'active'::person_status, null::date from organizations where slug = 'test-f'
  union all select id, 'Alt', 'Ehemalig', '00000000-0000-4000-8000-0000000000d2'::uuid, 'former', current_date - 400 from organizations where slug = 'test-f'
  union all select id, 'Neu', 'Ehemalig', '00000000-0000-4000-8000-0000000000d3'::uuid, 'former', current_date - 10 from organizations where slug = 'test-f';

set local role authenticated;
select set_config('request.jwt.claims', '{"sub": "00000000-0000-4000-8000-0000000000d1", "role": "authenticated", "sms": {"roles": {}}}', true);
select is((select count(*)::int from app.my_person_ids()), 1, 'aktives Mitglied unverändert');
select set_config('request.jwt.claims', '{"sub": "00000000-0000-4000-8000-0000000000d2", "role": "authenticated", "sms": {"roles": {}}}', true);
select is((select count(*)::int from app.my_person_ids()), 0, 'Ehemalige nach der Karenzzeit: keine eigene Person mehr');
select is((select count(*)::int from events), 0, 'und keine Termine');
select is((select count(*)::int from groups), 0, 'und keine Gruppen');
select set_config('request.jwt.claims', '{"sub": "00000000-0000-4000-8000-0000000000d3", "role": "authenticated", "sms": {"roles": {}}}', true);
select is((select count(*)::int from app.my_person_ids()), 1, 'Ehemalige innerhalb der Karenzzeit behalten den Zugriff');

select * from finish();
rollback;
