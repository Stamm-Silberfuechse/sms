-- Hooks (#73): only org.admin reads and writes them, a hook needs a recipient, the event of a Fundsache change is decided in one place. Rolled back.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select plan(13);

select app.apply_config('{"slug": "test-hooks", "name": "Stamm H",
  "roles": [{"key": "admin", "name": "Admin", "permissions": ["org.admin"]},
            {"key": "mv", "name": "MV", "permissions": ["persons.read"]}]}');
create temp table ids (name text primary key, id uuid not null);
grant select on ids to authenticated;
insert into ids select 'org', id from organizations where slug = 'test-hooks';
create function pg_temp.id(n text) returns uuid language sql stable as $$ select id from ids where name = n $$;
insert into accounts (id) values ('00000000-0000-4000-8000-0000000000c1'), ('00000000-0000-4000-8000-0000000000c2');
insert into fundsachen (organization_id, title) values (pg_temp.id('org'), 'Jacke');
insert into hooks (organization_id, area, event, action, to_roles) values (pg_temp.id('org'), 'fundsachen', 'created', 'push', array['mv']);

-- the decision
select is(app.fundsache_hook_event(null, (select f from fundsachen f where title = 'Jacke')), 'created', 'insert = created');
select is(app.fundsache_hook_event((select f from fundsachen f where title = 'Jacke'), null), 'deleted', 'delete = deleted');
select is(app.fundsache_hook_event((select f from fundsachen f where title = 'Jacke'),
  jsonb_populate_record(null::fundsachen, to_jsonb((select f from fundsachen f where title = 'Jacke')) || '{"claimed": true}')), 'claimed', 'claimed false -> true');
select is(app.fundsache_hook_event((select f from fundsachen f where title = 'Jacke'),
  jsonb_populate_record(null::fundsachen, to_jsonb((select f from fundsachen f where title = 'Jacke')) || '{"archived": true}')), 'archived', 'archived false -> true');
select is(app.fundsache_hook_event((select f from fundsachen f where title = 'Jacke'),
  jsonb_populate_record(null::fundsachen, to_jsonb((select f from fundsachen f where title = 'Jacke')) || '{"title": "Mütze"}')), 'updated', 'any other change = updated');
select is(app.fundsache_hook_event(jsonb_populate_record(null::fundsachen, '{"claimed": true}'),
  jsonb_populate_record(null::fundsachen, '{"claimed": true}')), 'updated', 'already claimed stays updated');

-- a hook needs a recipient
select throws_ok(format($$insert into hooks (organization_id, area, event, action) values (%L, 'fundsachen', 'created', 'mail')$$, pg_temp.id('org')),
  '23514', null, 'no recipient, no hook');
select throws_ok(format($$insert into hooks (organization_id, area, event, action, to_actor) values (%L, 'termine', 'created', 'mail', true)$$, pg_temp.id('org')),
  '23514', null, 'only known areas');

-- access
set local role authenticated;
select set_config('request.jwt.claims', '{"sub": "00000000-0000-4000-8000-0000000000c1", "role": "authenticated", "sms": {"roles": {"test-hooks": ["admin"]}}}', true);
select is((select count(*)::int from hooks), 1, 'the administration reads hooks');
select lives_ok(format($$insert into hooks (organization_id, area, event, action, to_actor) values (%L, 'fundsachen', 'claimed', 'mail', true)$$, pg_temp.id('org')),
  'and creates them');
select set_config('request.jwt.claims', '{"sub": "00000000-0000-4000-8000-0000000000c2", "role": "authenticated", "sms": {"roles": {"test-hooks": ["mv"]}}}', true);
select is((select count(*)::int from hooks), 0, 'others see none');
select throws_ok(format($$insert into hooks (organization_id, area, event, action, to_actor) values (%L, 'fundsachen', 'archived', 'mail', true)$$, pg_temp.id('org')),
  '42501', null, 'and create none');
select lives_ok($$insert into account_preferences (account_id, key, enabled) values ('00000000-0000-4000-8000-0000000000c2', 'hooks', false)$$, 'the hooks preference is allowed');
reset role;

select * from finish();
rollback;
