-- Kassenbuch, Kontoauszüge importieren (#18): the rows of a bank statement file (CSV, CAMT.053, MT940) per account, read by sms-api
-- (deploy/api/src/bank-statements.js). A row is never a booking by itself: the treasurer turns it into a draft (which is then booked as usual),
-- links it to a booking that exists already, or ignores it. Duplicates (the same row in an overlapping file) are recognized by a fingerprint
-- per account. The IBAN of the other party is bank data: it is stored encrypted (sms-api, vault.js) and only used there to suggest which member paid.
--   ledger_bank_imports   one per file: format, counts, the closing balance the file reports (compared with the book balance)
--   ledger_bank_lines     one per row; status open | ignored, entry_id = the booking it is tied to (a deleted draft frees the row again)
create table public.ledger_bank_imports (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations on delete cascade,
  account_id uuid not null,
  name text not null check (length(btrim(name)) between 1 and 200),
  format text not null check (format in ('csv', 'camt', 'mt940')),
  lines_total integer not null default 0,
  lines_new integer not null default 0,
  period_from date,
  period_to date,
  closing_cents bigint,
  closing_date date,
  created_at timestamptz not null default now(),
  created_by uuid default auth.uid(),
  unique (organization_id, id),
  foreign key (organization_id, account_id) references public.ledger_accounts (organization_id, id) on delete restrict
);
create index ledger_bank_imports_account on public.ledger_bank_imports (account_id, created_at desc);

create table public.ledger_bank_lines (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  account_id uuid not null,
  import_id uuid not null,
  booking_date date not null,
  value_date date,
  direction text not null check (direction in ('in', 'out')),
  amount_cents bigint not null check (amount_cents > 0),
  counterparty text not null default '' check (length(counterparty) <= 200),
  iban text check (iban is null or app.is_sealed(iban)),          -- encrypted by sms-api
  iban_hint text not null default '' check (length(iban_hint) <= 8), -- the last four characters, to recognize it
  purpose text not null default '' check (length(purpose) <= 1000),
  reference text not null default '' check (length(reference) <= 200),
  fingerprint text not null check (length(fingerprint) between 16 and 128),
  status text not null default 'open' check (status in ('open', 'ignored')),
  entry_id uuid,
  created_at timestamptz not null default now(),
  created_by uuid default auth.uid(),
  updated_at timestamptz,
  updated_by uuid,
  unique (account_id, fingerprint),
  foreign key (organization_id, account_id) references public.ledger_accounts (organization_id, id) on delete restrict,
  foreign key (organization_id, import_id) references public.ledger_bank_imports (organization_id, id) on delete cascade,
  -- a deleted draft frees the row (ON DELETE SET NULL of only this column)
  foreign key (organization_id, entry_id) references public.ledger_entries (organization_id, id) on delete set null (entry_id)
);
create index ledger_bank_lines_account on public.ledger_bank_lines (account_id, booking_date desc);
create unique index ledger_bank_lines_entry on public.ledger_bank_lines (entry_id) where entry_id is not null;
create trigger touch before update on public.ledger_bank_lines for each row execute function app.touch();

-- the rows themselves never change, only what the treasurer decides about them
create function app.guard_ledger_bank_line() returns trigger language plpgsql as $$
begin
  if (new.organization_id, new.account_id, new.import_id, new.booking_date, new.value_date, new.direction, new.amount_cents, new.counterparty,
      new.iban, new.iban_hint, new.purpose, new.reference, new.fingerprint)
     is distinct from
     (old.organization_id, old.account_id, old.import_id, old.booking_date, old.value_date, old.direction, old.amount_cents, old.counterparty,
      old.iban, old.iban_hint, old.purpose, old.reference, old.fingerprint) then
    raise exception 'Importierte Zeilen bleiben, wie die Bank sie geliefert hat' using errcode = '42501';
  end if;
  return new;
end $$;
create trigger guard before update on public.ledger_bank_lines for each row execute function app.guard_ledger_bank_line();

alter table public.ledger_bank_imports enable row level security;
alter table public.ledger_bank_lines enable row level security;
create policy read on public.ledger_bank_imports for select to authenticated using (app.can(organization_id, 'ledger.read'));
-- files are read by sms-api only (it encrypts the IBANs): inserting needs its marker as well
create policy add on public.ledger_bank_imports for insert to authenticated
  with check (app.can(organization_id, 'ledger.write') and coalesce(current_setting('sms.via_api', true), '') = 'on');
create policy counts on public.ledger_bank_imports for update to authenticated
  using (app.can(organization_id, 'ledger.write')) with check (app.can(organization_id, 'ledger.write'));
create policy remove on public.ledger_bank_imports for delete to authenticated using (app.can(organization_id, 'ledger.write'));
create policy read on public.ledger_bank_lines for select to authenticated using (app.can(organization_id, 'ledger.read'));
create policy add on public.ledger_bank_lines for insert to authenticated
  with check (app.can(organization_id, 'ledger.write') and coalesce(current_setting('sms.via_api', true), '') = 'on');
create policy decide on public.ledger_bank_lines for update to authenticated
  using (app.can(organization_id, 'ledger.write')) with check (app.can(organization_id, 'ledger.write'));
create trigger zz_activity after insert or update or delete on public.ledger_bank_imports for each row execute function app.log_activity();
create trigger zz_activity after update on public.ledger_bank_lines for each row execute function app.log_activity();

-- a row becomes a draft booking (text from the other party and the purpose; with a category it gets one split over the whole amount)
create function public.ledger_line_draft(line uuid, category uuid default null) returns uuid language plpgsql set search_path = '' as $$
declare
  l public.ledger_bank_lines;
  entry uuid;
  txt text;
begin
  select * into l from public.ledger_bank_lines where id = line for update;
  if not found or not app.can(l.organization_id, 'ledger.write') then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if l.entry_id is not null or l.status <> 'open' then
    raise exception 'Diese Zeile ist schon erledigt' using errcode = '22023';
  end if;
  txt := left(btrim(concat_ws(': ', nullif(btrim(l.counterparty), ''), nullif(btrim(regexp_replace(l.purpose, '\s+', ' ', 'g')), ''))), 300);
  insert into public.ledger_entries (organization_id, account_id, entry_date, direction, amount_cents, text)
  values (l.organization_id, l.account_id, l.booking_date, l.direction, l.amount_cents, coalesce(nullif(txt, ''), 'Bankbuchung'))
  returning id into entry;
  if category is not null then
    insert into public.ledger_splits (organization_id, entry_id, category_id, amount_cents) values (l.organization_id, entry, category, l.amount_cents);
  end if;
  update public.ledger_bank_lines set entry_id = entry where id = line;
  return entry;
end $$;

-- a row is tied to a booking that exists already (same account, direction and amount; one row per booking)
create function public.ledger_line_link(line uuid, entry uuid) returns void language plpgsql set search_path = '' as $$
declare
  l public.ledger_bank_lines;
  e public.ledger_entries;
begin
  select * into l from public.ledger_bank_lines where id = line for update;
  if not found or not app.can(l.organization_id, 'ledger.write') then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  select * into e from public.ledger_entries where id = entry and organization_id = l.organization_id;
  if not found then
    raise exception 'Diese Buchung gibt es nicht' using errcode = '22023';
  end if;
  if l.entry_id is not null or l.status <> 'open' then
    raise exception 'Diese Zeile ist schon erledigt' using errcode = '22023';
  end if;
  if e.account_id <> l.account_id or e.direction <> l.direction or e.amount_cents <> l.amount_cents or e.status = 'reversed' then
    raise exception 'Konto, Richtung und Betrag der Buchung müssen zur Zeile passen' using errcode = '22023';
  end if;
  if exists (select 1 from public.ledger_bank_lines where entry_id = entry) then
    raise exception 'Diese Buchung gehört schon zu einer anderen Zeile' using errcode = '22023';
  end if;
  update public.ledger_bank_lines set entry_id = entry where id = line;
end $$;

-- undo: the row is open again (a draft made from it stays a draft; delete it in the bookings if it is not wanted)
create function public.ledger_line_unlink(line uuid) returns void language plpgsql set search_path = '' as $$
begin
  update public.ledger_bank_lines set entry_id = null, status = 'open' where id = line;
  if not found then
    raise exception 'not allowed' using errcode = '42501';
  end if;
end $$;

create function public.ledger_line_ignore(line uuid, ignored boolean) returns void language plpgsql set search_path = '' as $$
begin
  update public.ledger_bank_lines set status = case when ignored then 'ignored' else 'open' end where id = line and entry_id is null;
  if not found then
    raise exception 'Diese Zeile lässt sich nicht ändern' using errcode = '22023';
  end if;
end $$;

-- the book balance of an account at the end of a day (booked and reversed entries, as ledger_statement_balances), to compare with the bank
create function public.ledger_book_balance(account uuid, at date) returns bigint language plpgsql stable security definer set search_path = '' as $$
declare
  a public.ledger_accounts;
begin
  select * into a from public.ledger_accounts where id = account;
  if not found or not app.can(a.organization_id, 'ledger.read') then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  return a.opening_cents + coalesce((
    select sum(case e.direction when 'in' then e.amount_cents else -e.amount_cents end) from public.ledger_entries e
    where e.account_id = a.id and e.status in ('booked', 'reversed') and e.entry_date >= a.opening_date and e.entry_date <= at), 0)::bigint;
end $$;

revoke execute on function public.ledger_line_draft(uuid, uuid), public.ledger_line_link(uuid, uuid), public.ledger_line_unlink(uuid),
  public.ledger_line_ignore(uuid, boolean), public.ledger_book_balance(uuid, date) from anon, public;
grant execute on function public.ledger_line_draft(uuid, uuid), public.ledger_line_link(uuid, uuid), public.ledger_line_unlink(uuid),
  public.ledger_line_ignore(uuid, boolean), public.ledger_book_balance(uuid, date) to authenticated;

-- the dashboard counts imported rows nobody has decided about yet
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
    'statements_unreconciled', (select count(*) from public.ledger_statements s where s.organization_id = org and s.reviewed_at is null),
    'bank_lines_open', (select count(*) from public.ledger_bank_lines l where l.organization_id = org and l.status = 'open' and l.entry_id is null));
  if app.can(org, 'fees.read') then
    res := res || jsonb_build_object('fees_open', (select count(*) from public.ledger_dues(org) d where not d.paid));
  end if;
  return res;
end $$;
