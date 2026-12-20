-- Attachment paths and push addresses are checked (#250, audit finding SMS-SEC-023). mails.attachments and events.attachments were free
-- JSON, so a path like "<org>/../avatars/x" could make sms-api fetch any stored file with its service key. Now every path has to be of the
-- form <own organization>/<folder>/.../<file> without "." or ".." parts. Push addresses (written straight from the browser, called by
-- sms-api) have to be https addresses of a named host, not an IP address or an internal name.
-- The constraints are NOT VALID so rows from before don't block the migration; they are checked on every insert and update, and
-- validated right away when the existing rows are fine.

create function app.attachments_ok(org uuid, attachments jsonb) returns boolean
  language sql immutable set search_path = '' as $$
  select case when jsonb_typeof(attachments) <> 'array' then false else not exists (
    select 1 from jsonb_array_elements(attachments) a
    where jsonb_typeof(a) <> 'object'
       or coalesce(jsonb_typeof(a -> 'path'), '') <> 'string'
       or (a ->> 'path') !~ ('^' || org::text || '/[^/]+(/[^/]+)*$')
       or exists (select 1 from unnest(string_to_array(a ->> 'path', '/')) part where part in ('.', '..'))
  ) end $$;

alter table public.mails add constraint mails_attachments_paths
  check (app.attachments_ok(organization_id, attachments)) not valid;
alter table public.events add constraint events_attachments_paths
  check (app.attachments_ok(organization_id, attachments)) not valid;

alter table public.push_subscriptions add constraint push_subscriptions_https
  check (endpoint ~* '^https://[a-z0-9-]+(\.[a-z0-9-]+)+(:[0-9]+)?(/|$)'
         and endpoint !~* '^https://([0-9]+\.){3}[0-9]+'
         and endpoint !~* '^https://[^/]*\.(local|internal|localhost|lan|home)(:|/|$)') not valid;

do $$
declare c record;
begin
  for c in select conrelid::regclass as t, conname from pg_constraint
           where conname in ('mails_attachments_paths', 'events_attachments_paths', 'push_subscriptions_https') loop
    begin
      execute format('alter table %s validate constraint %I', c.t, c.conname);
    exception when check_violation then
      raise notice 'constraint % stays NOT VALID: older rows do not fit it', c.conname;
    end;
  end loop;
end $$;
