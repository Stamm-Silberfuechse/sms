-- Kassenbuch, Kontoauszüge (issue #313): statements of the accounts (PDF or images) per period, stored encrypted in the bucket "ledger" by sms-api, with the
-- closing balance the statement shows (to compare with the book balance) and the status "geprüft": the treasurer confirms that the bookings are complete.

create table public.ledger_statements (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  account_id uuid not null,
  period_from date not null,
  period_to date not null,
  closing_cents bigint,                                     -- balance at the end of the period according to the statement (optional)
  name text not null check (length(btrim(name)) between 1 and 160),
  mime_type text not null check (mime_type in ('application/pdf', 'image/jpeg', 'image/png', 'image/webp')),
  size bigint not null check (size > 0),
  storage_path text not null,
  retain_until date,
  reviewed_by uuid,
  reviewed_at timestamptz,
  created_at timestamptz not null default now(),
  created_by uuid default auth.uid(),
  unique (organization_id, id),
  check (period_to >= period_from),
  foreign key (organization_id, account_id) references public.ledger_accounts (organization_id, id) on delete restrict
);
create index ledger_statements_account on public.ledger_statements (account_id, period_to desc);

-- the file and its period never change; a reviewed statement is kept (ten years after the end of its period)
create function app.guard_ledger_statement() returns trigger language plpgsql as $$
begin
  if tg_op = 'INSERT' then
    new.retain_until := make_date(extract(year from new.period_to)::integer + 10, 12, 31);
    new.reviewed_by := null;
    new.reviewed_at := null;
    return new;
  elsif tg_op = 'DELETE' then
    if old.reviewed_at is not null then
      raise exception 'Ein geprüfter Kontoauszug wird aufbewahrt und nicht gelöscht' using errcode = '42501';
    end if;
    return old;
  end if;
  if not app.ledger_op() then
    raise exception 'Kontoauszüge werden nur über „geprüft“ geändert' using errcode = '42501';
  end if;
  return new;
end $$;
create trigger guard before insert or update or delete on public.ledger_statements for each row execute function app.guard_ledger_statement();

alter table public.ledger_statements enable row level security;
create policy read on public.ledger_statements for select to authenticated using (app.can(organization_id, 'ledger.read'));
create policy write on public.ledger_statements for all to authenticated
  using (app.can(organization_id, 'ledger.write')) with check (app.can(organization_id, 'ledger.write'));
create trigger zz_activity after insert or update or delete on public.ledger_statements for each row execute function app.log_activity();

create function public.review_ledger_statement(statement uuid, done boolean) returns void language plpgsql security definer set search_path = '' as $$
declare
  org uuid;
begin
  select organization_id into org from public.ledger_statements where id = statement;
  if org is null or not app.can(org, 'ledger.write') then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  perform set_config('app.ledger_op', 'on', true);
  update public.ledger_statements set reviewed_by = case when done then auth.uid() end, reviewed_at = case when done then now() end where id = statement;
  perform set_config('app.ledger_op', 'off', true);
end $$;

-- the book balance of the account at the end of each statement's period (to compare with the closing balance on the statement)
create function public.ledger_statement_balances(org uuid) returns table (statement_id uuid, book_cents bigint)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not app.can(org, 'ledger.read') then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  return query
    select s.id, a.opening_cents + coalesce((
      select sum(case e.direction when 'in' then e.amount_cents else -e.amount_cents end) from public.ledger_entries e
      where e.account_id = a.id and e.status in ('booked', 'reversed') and e.entry_date >= a.opening_date and e.entry_date <= s.period_to), 0)::bigint
    from public.ledger_statements s join public.ledger_accounts a on a.id = s.account_id
    where s.organization_id = org;
end $$;
revoke execute on function public.review_ledger_statement(uuid, boolean), public.ledger_statement_balances(uuid) from anon, public;
grant execute on function public.review_ledger_statement(uuid, boolean), public.ledger_statement_balances(uuid) to authenticated;

-- statements are no orphans while a row refers to them
create or replace function app.ledger_orphans(org uuid) returns table (name text, size bigint, created_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select o.name, coalesce((o.metadata ->> 'size')::bigint, 0), o.created_at
  from storage.objects o
  where o.bucket_id = 'ledger' and split_part(o.name, '/', 1) = org::text
    and not exists (select 1 from public.ledger_receipts f where f.organization_id = org and f.storage_path = o.name)
    and not exists (select 1 from public.ledger_statements s where s.organization_id = org and s.storage_path = o.name)
$$;

-- the dashboard counts statements that are not confirmed yet
create or replace function public.ledger_open_points(org uuid) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  res jsonb;
begin
  if not app.can(org, 'ledger.read') then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  res := jsonb_build_object(
    'no_receipt', (select count(*) from public.ledger_entries e
                   where e.organization_id = org and e.status = 'booked' and e.kind = 'entry' and e.reverses_id is null
                     and not exists (select 1 from public.ledger_receipts r where r.entry_id = e.id)),
    'pending_approval', (select count(*) from public.ledger_entries e where e.organization_id = org and e.status = 'pending'),
    'drafts', (select count(*) from public.ledger_entries e where e.organization_id = org and e.status = 'draft'),
    'templates_due', (select count(*) from public.ledger_templates t where t.organization_id = org and t.active and t.next_due <= current_date),
    'claims_open', (select count(*) from public.ledger_claims c where c.organization_id = org and c.status in ('submitted', 'checked', 'approved')),
    'statements_unreconciled', (select count(*) from public.ledger_statements s where s.organization_id = org and s.reviewed_at is null));
  if app.can(org, 'fees.read') then
    res := res || jsonb_build_object('fees_open', (select count(*) from public.ledger_dues(org) d where not d.paid));
  end if;
  return res;
end $$;
