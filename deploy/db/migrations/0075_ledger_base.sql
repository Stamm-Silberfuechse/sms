-- Kassenbuch (issue #302): the base data of the cash book. Accounts/cash boxes, top categories and actions/trips.
-- All money is stored as whole cents (bigint), never as a floating point number.
-- Rights: ledger.read (treasurer, board, auditors), ledger.write (treasurer; includes read), ledger.approve (second signature of
-- bookings above the limit set in the organization settings, issue #305; includes read).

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
    'lists.write',
    'announcements.write',
    'documents.read', 'documents.write',
    'signatures.read',
    'tickets.read', 'tickets.write',
    'ledger.read', 'ledger.write', 'ledger.approve'
  ]::text[] $$;

create or replace function app.expand_permissions(perms text[]) returns text[] language sql immutable as $$
  select array(
    select distinct p from (
      select unnest(case when 'all' = any (perms) then app.permission_keys() else perms end) as p
      union all
      select replace(x, '.write', '.read') from unnest(perms) x where x like '%.write'
      union all
      select 'mails.read' where 'mails.approve' = any (perms)
      union all
      select 'ledger.read' where 'ledger.approve' = any (perms)
    ) granted
    where p <> 'all' and p = any (app.permission_keys())
    order by 1) $$;

create table public.ledger_accounts (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations on delete cascade,
  name text not null check (length(btrim(name)) between 1 and 80),
  kind text not null default 'bank' check (kind in ('bank', 'bar')),
  opening_cents bigint not null default 0,                       -- balance on opening_date
  opening_date date not null default current_date,
  active boolean not null default true,
  note text not null default '' check (length(note) <= 1000),
  sort integer not null default 0,
  created_at timestamptz not null default now(),
  created_by uuid default auth.uid(),
  updated_at timestamptz,
  updated_by uuid,
  unique (organization_id, id),
  unique (organization_id, name)
);

create table public.ledger_categories (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations on delete cascade,
  name text not null check (length(btrim(name)) between 1 and 80),
  active boolean not null default true,
  sort integer not null default 0,
  created_at timestamptz not null default now(),
  created_by uuid default auth.uid(),
  updated_at timestamptz,
  updated_by uuid,
  unique (organization_id, id),
  unique (organization_id, name)
);

create table public.ledger_actions (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations on delete cascade,
  name text not null check (length(btrim(name)) between 1 and 120),
  starts_on date,
  ends_on date,
  budget_cents bigint check (budget_cents >= 0),                 -- optional
  status text not null default 'offen' check (status in ('offen', 'abgeschlossen')),
  event_id uuid,                                                 -- optional: the calendar event of the trip
  note text not null default '' check (length(note) <= 1000),
  created_at timestamptz not null default now(),
  created_by uuid default auth.uid(),
  updated_at timestamptz,
  updated_by uuid,
  unique (organization_id, id),
  unique (organization_id, name),
  check (ends_on is null or starts_on is null or ends_on >= starts_on),
  foreign key (organization_id, event_id) references public.events (organization_id, id) on delete set null (event_id)
);
create index ledger_actions_org on public.ledger_actions (organization_id, starts_on desc);

do $$
declare
  t text;
begin
  foreach t in array array['ledger_accounts', 'ledger_categories', 'ledger_actions'] loop
    execute format('create trigger touch before update on public.%I for each row execute function app.touch()', t);
    execute format('alter table public.%I enable row level security', t);
    execute format($p$create policy read on public.%I for select to authenticated using (app.can(organization_id, 'ledger.read'))$p$, t);
    execute format($p$create policy write on public.%I for all to authenticated
      using (app.can(organization_id, 'ledger.write')) with check (app.can(organization_id, 'ledger.write'))$p$, t);
    execute format('create trigger zz_activity after insert or update or delete on public.%I for each row execute function app.log_activity()', t);
  end loop;
end $$;
