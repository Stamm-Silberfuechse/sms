-- 1. Mail server per organization (SMTP host, port, login; the password encrypted by sms-api with SETTINGS_KEY).
--    Only sms-api reads and writes it (no policies); the app goes through /api/admin/mail-settings.
-- 2. Finances for the Kassenwart: yearly fees (amount per year, months per member), creditor data and SEPA direct
--    debit runs (the XML is built by sms-api, see deploy/api/sepa/).
-- 3. Saved member lists and list templates (columns, filters, source), for leaders and roles with lists.write;
--    templates need lists.templates. The data in a list always follows the viewer's own access (RLS).

create or replace function app.permission_keys() returns text[] language sql immutable as $$
  select array[
    'all', 'org.admin',
    'persons.read', 'persons.write',
    'health.read', 'health.write',
    'bank.read', 'bank.write',
    'groups.read', 'groups.write',
    'events.write',
    'registrations.read', 'registrations.write',
    'attendance.read',
    'awards.read', 'awards.write',
    'faces.read', 'faces.write',
    'mails.read', 'mails.write', 'mails.approve',
    'galleries.write',
    'fundsachen.write',
    'feed.write',
    'media.read',
    'log.read',
    'fees.read', 'fees.write',
    'lists.write', 'lists.templates'
  ]::text[] $$;

-- ---------------------------------------------------------------------------------------------
-- 1. Mail server
-- ---------------------------------------------------------------------------------------------
create table public.mail_settings (
  organization_id uuid primary key references public.organizations on delete cascade,
  host text not null default '',
  port integer not null default 587 check (port between 1 and 65535),
  security text not null default 'starttls' check (security in ('starttls', 'tls', 'none')),
  username text not null default '',
  password_enc text,            -- AES-256-GCM by sms-api; never leaves the server
  dry_run boolean not null default true,
  reply_to text not null default '',
  updated_at timestamptz not null default now(),
  updated_by uuid
);
alter table public.mail_settings enable row level security;

-- ---------------------------------------------------------------------------------------------
-- 2. Fees and SEPA
-- ---------------------------------------------------------------------------------------------
create table public.fee_settings (
  organization_id uuid primary key references public.organizations on delete cascade,
  creditor_name text not null default '',
  creditor_iban text not null default '',
  creditor_bic text not null default '',
  creditor_id text not null default '',      -- Gläubiger-Identifikationsnummer
  updated_at timestamptz,
  updated_by uuid
);

create table public.fee_years (
  organization_id uuid not null references public.organizations on delete cascade,
  year integer not null check (year between 2000 and 2100),
  amount numeric(8, 2) not null default 0 check (amount >= 0),   -- for the whole year (12 months)
  reference text not null default '',                           -- Verwendungszweck, the first name is appended
  note text not null default '',
  created_at timestamptz not null default now(),
  created_by uuid default auth.uid(),
  updated_at timestamptz,
  updated_by uuid,
  primary key (organization_id, year)
);

create table public.sepa_runs (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations on delete cascade,
  year integer,
  collection_date date not null,
  reference text not null,
  seq_type text not null check (seq_type in ('OOFF', 'FRST', 'RCUR', 'FNAL')),
  schema text not null,
  count integer not null,
  total numeric(10, 2) not null,
  xml text not null,
  skipped jsonb not null default '[]',      -- [{"person_id", "name", "reason"}]
  created_at timestamptz not null default now(),
  created_by uuid,
  unique (organization_id, id)
);

create table public.fee_entries (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  year integer not null,
  person_id uuid not null,
  months smallint not null default 12 check (months between 0 and 12),
  amount numeric(8, 2) check (amount >= 0),  -- null: the year's amount * months / 12
  note text not null default '',
  sepa_run_id uuid,
  collected_at timestamptz,
  created_at timestamptz not null default now(),
  created_by uuid default auth.uid(),
  updated_at timestamptz,
  updated_by uuid,
  unique (person_id, year),
  foreign key (organization_id, year) references public.fee_years (organization_id, year) on delete cascade,
  foreign key (organization_id, person_id) references public.persons (organization_id, id) on delete cascade,
  foreign key (organization_id, sepa_run_id) references public.sepa_runs (organization_id, id) on delete set null (sepa_run_id)
);
create index fee_entries_year on public.fee_entries (organization_id, year);
create trigger touch before update on public.fee_years for each row execute function app.touch();
create trigger touch before update on public.fee_entries for each row execute function app.touch();
create trigger touch before update on public.fee_settings for each row execute function app.touch();

alter table public.fee_settings enable row level security;
alter table public.fee_years enable row level security;
alter table public.fee_entries enable row level security;
alter table public.sepa_runs enable row level security;
create policy read on public.fee_settings for select to authenticated using (app.can(organization_id, 'fees.read'));
create policy write on public.fee_settings for all to authenticated
  using (app.can(organization_id, 'fees.write')) with check (app.can(organization_id, 'fees.write'));
create policy read on public.fee_years for select to authenticated using (app.can(organization_id, 'fees.read'));
create policy write on public.fee_years for all to authenticated
  using (app.can(organization_id, 'fees.write')) with check (app.can(organization_id, 'fees.write'));
create policy read on public.fee_entries for select to authenticated using (app.can(organization_id, 'fees.read'));
create policy write on public.fee_entries for all to authenticated
  using (app.can(organization_id, 'fees.write')) with check (app.can(organization_id, 'fees.write'));
-- runs are written by sms-api (it builds the XML); the app reads them
create policy read on public.sepa_runs for select to authenticated using (app.can(organization_id, 'fees.read'));

-- ---------------------------------------------------------------------------------------------
-- 3. Lists
-- ---------------------------------------------------------------------------------------------
-- leaders of a group of the organization, or lists.write
create function app.can_use_lists(org uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select app.can(org, 'lists.write')
      or exists (select 1 from public.groups g where g.organization_id = org and g.id in (select app.led_group_ids())) $$;
grant execute on function app.can_use_lists(uuid) to authenticated, service_role;

create table public.member_lists (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations on delete cascade,
  kind text not null default 'list' check (kind in ('list', 'template')),
  name text not null check (length(trim(name)) between 1 and 120),
  description text not null default '',
  columns jsonb not null default '[]',     -- ["first_name", "health.allergies", ...] in order
  filters jsonb not null default '[]',     -- [{"column", "op", "value"}]
  source jsonb not null default '{"type": "all"}',   -- all | groups (+ ids) | event (+ id)
  sort jsonb not null default '[]',        -- [{"key", "order"}]
  shared boolean not null default false,   -- lists: visible to everyone who may use lists; templates always are
  created_at timestamptz not null default now(),
  created_by uuid default auth.uid(),
  updated_at timestamptz,
  updated_by uuid
);
create index member_lists_org on public.member_lists (organization_id);
create trigger touch before update on public.member_lists for each row execute function app.touch();
alter table public.member_lists enable row level security;
create policy read on public.member_lists for select to authenticated
  using (app.can_use_lists(organization_id) and (created_by = auth.uid() or shared or kind = 'template'));
create policy write on public.member_lists for all to authenticated
  using (app.can_use_lists(organization_id) and (
    case when kind = 'template' then app.can(organization_id, 'lists.templates')
         else created_by = auth.uid() or app.can(organization_id, 'org.admin') end))
  with check (app.can_use_lists(organization_id) and (
    case when kind = 'template' then app.can(organization_id, 'lists.templates')
         else created_by = auth.uid() or app.can(organization_id, 'org.admin') end));

-- ---------------------------------------------------------------------------------------------
-- activity log for the new tables (mail settings and SEPA runs are logged by sms-api: secrets, large XML)
-- ---------------------------------------------------------------------------------------------
do $$
declare
  t text;
begin
  foreach t in array array['fee_settings', 'fee_years', 'fee_entries', 'member_lists'] loop
    execute format('create trigger zz_activity after insert or update or delete on public.%I for each row execute function app.log_activity()', t);
  end loop;
end $$;
