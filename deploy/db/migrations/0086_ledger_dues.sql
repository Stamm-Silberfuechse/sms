-- Kassenbuch, Beiträge und Teilnehmergebühren (issue #312): the cash book looks at what members still owe (yearly fees from fee_entries, participation fees
-- of registrations) and ties incoming payments (bookings) to those claims. Nothing is copied: it builds on the existing tables.
--   * ledger_dues(): the list of open and paid claims per person (needs ledger.read and fees.read: it names members)
--   * assign_ledger_payment()/unassign_ledger_payment(): a booked income entry pays one or several claims (never more than the entry's amount)
--   * book_sepa_run(): the money of a direct debit file arrives as one income booking; the claims of that run are marked as paid by it

alter table public.fee_entries
  add column paid_on date,
  add column payment_method text check (payment_method in ('sepa', 'transfer', 'cash')),
  add column paid_entry_id uuid;
alter table public.fee_entries add foreign key (organization_id, paid_entry_id) references public.ledger_entries (organization_id, id) on delete restrict;
alter table public.event_registrations add column paid_entry_id uuid;
alter table public.event_registrations add foreign key (organization_id, paid_entry_id) references public.ledger_entries (organization_id, id) on delete restrict;
alter table public.sepa_runs add column ledger_entry_id uuid;
alter table public.sepa_runs add foreign key (organization_id, ledger_entry_id) references public.ledger_entries (organization_id, id) on delete restrict;
create index fee_entries_paid_entry on public.fee_entries (paid_entry_id) where paid_entry_id is not null;
create index event_registrations_paid_entry on public.event_registrations (paid_entry_id) where paid_entry_id is not null;

-- unpaying a registration (also by taking a direct debit back) clears the link to the booking as well
create or replace function app.clear_payment() returns trigger
language plpgsql set search_path = '' as $$
begin
  if not new.paid then
    new.payment_method := null;
    new.paid_on := null;
    new.paid_entry_id := null;
  end if;
  return new;
end $$;

-- every claim on members: yearly fees and participation fees; year: the fee year, or the year of the event (null: all years)
create function public.ledger_dues(org uuid, y integer default null)
returns table (kind text, ref_id uuid, person_id uuid, person_name text, label text, amount_cents bigint, paid boolean, paid_on date, method text, entry_id uuid, year integer)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not (app.can(org, 'ledger.read') and app.can(org, 'fees.read')) then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  return query
    select 'fee'::text, e.id, e.person_id, btrim(p.first_name || ' ' || p.last_name), 'Beitrag ' || e.year,
      round(coalesce(e.amount, fy.amount * e.months / 12) * 100)::bigint,
      (e.collected_at is not null or e.paid_on is not null or e.paid_entry_id is not null),
      coalesce(e.paid_on, e.collected_at::date), coalesce(e.payment_method, case when e.collected_at is not null then 'sepa' end), e.paid_entry_id, e.year
    from public.fee_entries e
      join public.fee_years fy on fy.organization_id = e.organization_id and fy.year = e.year
      join public.persons p on p.id = e.person_id
    where e.organization_id = org and (y is null or e.year = y) and coalesce(e.amount, fy.amount * e.months / 12) > 0
    union all
    select 'event'::text, r.id, r.person_id, btrim(r.first_name || ' ' || r.last_name), 'Teilnahme: ' || ev.title,
      round(ev.registration_fee * 100)::bigint, r.paid, r.paid_on, r.payment_method, r.paid_entry_id, extract(year from ev.starts_at)::integer
    from public.event_registrations r join public.events ev on ev.id = r.event_id
    where r.organization_id = org and r.status = 'registered' and ev.registration_fee > 0 and (y is null or extract(year from ev.starts_at)::integer = y);
end $$;

-- a booked income entry pays a claim; the claims tied to one entry never add up to more than the entry
create function public.assign_ledger_payment(kind text, ref uuid, entry uuid) returns void language plpgsql security definer set search_path = '' as $$
declare
  e public.ledger_entries;
  org uuid;
  cents bigint;
  assigned bigint;
begin
  select * into e from public.ledger_entries where id = entry;
  if not found then
    raise exception 'Diese Buchung gibt es nicht' using errcode = '22023';
  end if;
  org := e.organization_id;
  if not (app.can(org, 'ledger.write') and app.can(org, 'fees.write')) then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if e.status <> 'booked' or e.direction <> 'in' or e.kind <> 'entry' then
    raise exception 'Zugeordnet wird eine gebuchte Einnahme' using errcode = '22023';
  end if;
  select d.amount_cents into cents from public.ledger_dues(org) d where d.kind = assign_ledger_payment.kind and d.ref_id = ref and not d.paid;
  if cents is null then
    raise exception 'Diese Forderung gibt es nicht oder sie ist schon bezahlt' using errcode = '22023';
  end if;
  select coalesce(sum(d.amount_cents), 0) into assigned from public.ledger_dues(org) d where d.entry_id = entry;
  if assigned + cents > e.amount_cents then
    raise exception 'Die Zahlung deckt die Forderungen nicht ab: % Cent sind schon zugeordnet, die Buchung hat % Cent', assigned, e.amount_cents using errcode = '22023';
  end if;
  if kind = 'fee' then
    update public.fee_entries set paid_on = e.entry_date, payment_method = 'transfer', paid_entry_id = entry where id = ref and organization_id = org;
  else
    update public.event_registrations set paid = true, paid_on = e.entry_date, payment_method = 'transfer', paid_entry_id = entry where id = ref and organization_id = org;
  end if;
end $$;

create function public.unassign_ledger_payment(kind text, ref uuid) returns void language plpgsql security definer set search_path = '' as $$
declare
  org uuid;
begin
  if kind = 'fee' then
    select organization_id into org from public.fee_entries where id = ref and paid_entry_id is not null;
  else
    select organization_id into org from public.event_registrations where id = ref and paid_entry_id is not null;
  end if;
  if org is null or not (app.can(org, 'ledger.write') and app.can(org, 'fees.write')) then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if kind = 'fee' then
    update public.fee_entries set paid_on = null, payment_method = null, paid_entry_id = null where id = ref;
  else
    update public.event_registrations set paid = false where id = ref;     -- the trigger clears method, date and link
  end if;
end $$;

-- the money of a direct debit file as one income booking (category, account, date of the credit); its claims are marked as paid by it
create function public.book_sepa_run(run uuid, account uuid, category uuid, on_date date) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  r public.sepa_runs;
  eid uuid;
  res jsonb;
  label text;
  cents bigint;
begin
  select * into r from public.sepa_runs where id = run for update;
  if not found or not (app.can(r.organization_id, 'ledger.write') and app.can(r.organization_id, 'fees.read')) then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if r.ledger_entry_id is not null then
    raise exception 'Diese Lastschrift ist schon verbucht' using errcode = '22023';
  end if;
  cents := round(r.total * 100)::bigint;
  label := left('Lastschrift ' || r.reference || ' (' || r.count || ')', 300);
  insert into public.ledger_entries (organization_id, account_id, entry_date, direction, amount_cents, text)
  values (r.organization_id, account, on_date, 'in', cents, label) returning id into eid;
  insert into public.ledger_splits (organization_id, entry_id, category_id, amount_cents) values (r.organization_id, eid, category, cents);
  res := app.ledger_book(eid);
  update public.sepa_runs set ledger_entry_id = eid where id = run;
  -- fee runs: the entries of the run; event runs: the registrations of the debited persons
  update public.fee_entries set paid_entry_id = eid, paid_on = coalesce(paid_on, on_date), payment_method = coalesce(payment_method, 'sepa')
    where sepa_run_id = run;
  update public.event_registrations reg set paid_entry_id = eid
    from public.event_debits d
    where d.sepa_run_id = run and reg.organization_id = r.organization_id and reg.event_id = d.event_id and reg.person_id = any (d.person_ids) and reg.paid;
  return res || jsonb_build_object('entry_id', eid);
end $$;

revoke execute on function public.ledger_dues(uuid, integer), public.assign_ledger_payment(text, uuid, uuid), public.unassign_ledger_payment(text, uuid),
  public.book_sepa_run(uuid, uuid, uuid, date) from anon, public;
grant execute on function public.ledger_dues(uuid, integer), public.assign_ledger_payment(text, uuid, uuid), public.unassign_ledger_payment(text, uuid),
  public.book_sepa_run(uuid, uuid, uuid, date) to authenticated;

-- the dashboard counts open claims (only for those who may see them)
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
    'claims_open', (select count(*) from public.ledger_claims c where c.organization_id = org and c.status in ('submitted', 'checked', 'approved')));
  if app.can(org, 'fees.read') then
    res := res || jsonb_build_object('fees_open', (select count(*) from public.ledger_dues(org) d where not d.paid));
  end if;
  return res;
end $$;
