-- Meta-Tests (#11): Regeln, die für jedes Objekt gelten, damit eine neue Tabelle oder Funktion sie nicht still bricht. Rolled back.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select plan(6);

-- every table the API exposes has row-level security
select is(array(select c.relname::text from pg_class c join pg_namespace n on n.oid = c.relnamespace
                where n.nspname = 'public' and c.relkind in ('r', 'p') and not c.relrowsecurity order by 1),
  '{}'::text[], 'every table in public has row-level security');

-- anonymous visitors (the public key) read no table and call no function of the API; public pages go through sms-api
select is(array(select c.relname::text from pg_class c join pg_namespace n on n.oid = c.relnamespace
                where n.nspname = 'public' and c.relkind in ('r', 'p', 'v', 'm')
                  and (has_table_privilege('anon', c.oid, 'select') or has_table_privilege('anon', c.oid, 'insert')
                       or has_table_privilege('anon', c.oid, 'update') or has_table_privilege('anon', c.oid, 'delete')) order by 1),
  '{}'::text[], 'anon has no table privileges in public');
select is(array(select p.proname::text from pg_proc p join pg_namespace n on n.oid = p.pronamespace
                where n.nspname = 'public' and has_function_privilege('anon', p.oid, 'execute') order by 1),
  '{}'::text[], 'anon can call no function in public (/rest/v1/rpc)');

-- functions running with the owner's rights fix their search_path (no shadowing through a schema of the caller)
select is(array(select n.nspname || '.' || p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace
                where n.nspname in ('public', 'app') and p.prosecdef
                  and not exists (select 1 from unnest(coalesce(p.proconfig, '{}')) c where c like 'search_path=%') order by 1),
  '{}'::text[], 'every security definer function sets its search_path');

-- views run with the rights of the caller, so row-level security applies to them
select is(array(select c.relname::text from pg_class c join pg_namespace n on n.oid = c.relnamespace
                where n.nspname = 'public' and c.relkind = 'v'
                  and not coalesce(c.reloptions && array['security_invoker=true', 'security_invoker=on'], false) order by 1),
  '{}'::text[], 'every view in public is security_invoker');

-- internal helpers in app that write or reveal across organizations stay closed for logins (grants.sql re-asserts it)
select is(array(select p.proname::text from pg_proc p join pg_namespace n on n.oid = p.pronamespace
                where n.nspname = 'app' and p.proname in ('apply_config', 'import_org', 'log_event', 'retention_candidates', 'website_data', 'mail_recipient_rows')
                  and has_function_privilege('authenticated', p.oid, 'execute') order by 1),
  '{}'::text[], 'internal app functions are not callable by logins');

select * from finish();
rollback;
