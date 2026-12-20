-- Einführung: the state of the tour and checklist belongs to the login (per organization). Rolled back.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select plan(7);

select app.apply_config('{"slug": "test-onb", "name": "Stamm O", "groups": [{"name": "Stamm O"}]}');
create temp table ids (name text primary key, id uuid not null);
grant select on ids to authenticated;
insert into ids select 'org', id from organizations where slug = 'test-onb';
create function pg_temp.id(n text) returns uuid language sql stable as $$ select id from ids where name = n $$;
insert into accounts (id, name, email) values ('00000000-0000-4000-8000-0000000000e1', 'Eins', 'eins@example.org'),
  ('00000000-0000-4000-8000-0000000000e2', 'Zwei', 'zwei@example.org');
insert into persons (organization_id, first_name, last_name, account_id) values
  (pg_temp.id('org'), 'Eins', 'O', '00000000-0000-4000-8000-0000000000e1'),
  (pg_temp.id('org'), 'Zwei', 'O', '00000000-0000-4000-8000-0000000000e2');

set local role authenticated;
select set_config('request.jwt.claims', '{"sub": "00000000-0000-4000-8000-0000000000e1", "role": "authenticated"}', true);
insert into onboarding (account_id, organization_id, key, status) values ('00000000-0000-4000-8000-0000000000e1', pg_temp.id('org'), 'tour', 'done');
insert into onboarding (account_id, organization_id, key, status) values ('00000000-0000-4000-8000-0000000000e1', pg_temp.id('org'), 'task:kinder', 'done');
select is((select count(*)::int from onboarding), 2, 'a login stores its own state');
select throws_ok($$insert into onboarding (account_id, organization_id, key, status) values ('00000000-0000-4000-8000-0000000000e1', pg_temp.id('org'), 'tour', 'later')$$, '23514', null, 'only done or skipped');
select throws_ok($$insert into onboarding (account_id, organization_id, key, status) values ('00000000-0000-4000-8000-0000000000e1', pg_temp.id('org'), 'Bad Key', 'done')$$, '23514', null, 'only plain keys');
select throws_ok($$insert into onboarding (account_id, organization_id, key, status) values ('00000000-0000-4000-8000-0000000000e2', pg_temp.id('org'), 'tour', 'done')$$, '42501', null, 'not for another login');
delete from onboarding where key = 'tour';
select is((select count(*)::int from onboarding), 1, 'repeating deletes the own rows');

select set_config('request.jwt.claims', '{"sub": "00000000-0000-4000-8000-0000000000e2", "role": "authenticated"}', true);
select is((select count(*)::int from onboarding), 0, 'another login sees none of it');
delete from onboarding;
reset role;
select is((select count(*)::int from onboarding where account_id = '00000000-0000-4000-8000-0000000000e1'), 1, 'and deletes none of it');

select * from finish();
rollback;
