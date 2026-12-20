-- Kassenbuch (issue #306): balances of the accounts, their monthly history, and the cash count protocol (Kassensturz).
-- Balance = opening balance + booked income - booked expenses of the entries dated from the opening day on (reversed originals and their reversals
-- cancel each other; drafts and bookings waiting for approval do not count yet).

create function public.ledger_account_balances(org uuid, on_date date default current_date)
returns table (account_id uuid, balance_cents bigint) language plpgsql stable security definer set search_path = '' as $$
begin
  if not app.can(org, 'ledger.read') then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  return query
    select a.id, a.opening_cents + coalesce(sum(case e.direction when 'in' then e.amount_cents else -e.amount_cents end), 0)::bigint
    from public.ledger_accounts a
    left join public.ledger_entries e on e.account_id = a.id and e.status in ('booked', 'reversed')
      and e.entry_date >= a.opening_date and e.entry_date <= on_date
    where a.organization_id = org
    group by a.id, a.opening_cents;
end $$;

-- month-end balances of one account, from the month of its opening day to the current month
create function public.ledger_account_history(org uuid, account uuid)
returns table (month date, balance_cents bigint) language plpgsql stable security definer set search_path = '' as $$
begin
  if not app.can(org, 'ledger.read') then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  return query
    select m::date, a.opening_cents + coalesce((
      select sum(case e.direction when 'in' then e.amount_cents else -e.amount_cents end) from public.ledger_entries e
      where e.account_id = a.id and e.status in ('booked', 'reversed') and e.entry_date >= a.opening_date
        and e.entry_date < (m + interval '1 month')::date), 0)::bigint
    from public.ledger_accounts a,
      generate_series(date_trunc('month', a.opening_date), date_trunc('month', current_date), interval '1 month') m
    where a.id = account and a.organization_id = org
    order by 1;
end $$;

create table public.ledger_cash_counts (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  account_id uuid not null,
  counted_on date not null,
  target_cents bigint not null,                        -- Soll: the book balance of the cash box on that day
  actual_cents bigint not null check (actual_cents >= 0),   -- Ist: what was counted
  difference_cents bigint generated always as (actual_cents - target_cents) stored,
  denominations jsonb not null default '{}',           -- {"5000": 2, "100": 7}: value in cents -> number of notes/coins
  note text not null default '' check (length(note) <= 1000),
  signed_by_name text not null check (length(btrim(signed_by_name)) between 1 and 120),
  signature text not null check (length(signature) between 1 and 200000),   -- the drawn signature (PNG data URL)
  created_at timestamptz not null default now(),
  created_by uuid default auth.uid(),
  foreign key (organization_id, account_id) references public.ledger_accounts (organization_id, id) on delete restrict
);
create index ledger_cash_counts_org on public.ledger_cash_counts (organization_id, counted_on desc);
alter table public.ledger_cash_counts enable row level security;
create policy read on public.ledger_cash_counts for select to authenticated using (app.can(organization_id, 'ledger.read'));
create trigger zz_activity after insert or update or delete on public.ledger_cash_counts for each row execute function app.log_activity();
-- a protocol is never changed or removed; it is written by record_cash_count
revoke insert, update, delete on public.ledger_cash_counts from authenticated;
create function app.guard_cash_count() returns trigger language plpgsql as $$
begin
  raise exception 'Ein Kassensturz-Protokoll wird nicht geändert oder gelöscht' using errcode = '42501';
end $$;
create trigger guard before update or delete on public.ledger_cash_counts for each row execute function app.guard_cash_count();

create function public.record_cash_count(org uuid, account uuid, on_date date, actual bigint, denominations jsonb, note text, signed_name text, signature text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  target bigint;
  id uuid;
begin
  if not app.can(org, 'ledger.write') then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if not exists (select 1 from public.ledger_accounts a where a.id = account and a.organization_id = org and a.kind = 'bar') then
    raise exception 'Ein Kassensturz ist nur für Barkassen möglich' using errcode = '22023';
  end if;
  select b.balance_cents into target from public.ledger_account_balances(org, on_date) b where b.account_id = account;
  insert into public.ledger_cash_counts (organization_id, account_id, counted_on, target_cents, actual_cents, denominations, note, signed_by_name, signature)
  values (org, account, on_date, target, actual, coalesce(denominations, '{}'), coalesce(note, ''), signed_name, signature) returning ledger_cash_counts.id into id;
  return id;
end $$;

revoke execute on function public.ledger_account_balances(uuid, date), public.ledger_account_history(uuid, uuid),
  public.record_cash_count(uuid, uuid, date, bigint, jsonb, text, text, text) from anon, public;
grant execute on function public.ledger_account_balances(uuid, date), public.ledger_account_history(uuid, uuid),
  public.record_cash_count(uuid, uuid, date, bigint, jsonb, text, text, text) to authenticated;
