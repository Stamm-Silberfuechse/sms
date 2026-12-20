-- Kassenbuch, Vier-Augen-Freigabe und Jahresabschluss (issue #305).
-- 1. Four eyes: an income/expense booking from the limit in the organization settings (settings.ledger.approval_limit_cents, checked on the total of
--    the receipt, not on the splits) is not booked by "Buchen" but submitted (status pending). A second person with ledger.approve (the Stammesführung)
--    approves it - then it is booked and gets its receipt number - or sends it back to the draft with a note. Whoever submitted can not approve it.
--    Transfers between accounts and reversals do not change what was approved and are not held back.
-- 2. Closing a year: ledger_years. In a closed year nothing can be created or booked any more; corrections are made by a reversal, which is booked
--    in the open year (the reversal has today's date). Reopening needs ledger.approve and is logged.

alter table public.ledger_entries
  add column submitted_by uuid, add column submitted_at timestamptz,
  add column approved_by uuid, add column approved_at timestamptz,
  add column reject_note text not null default '' check (length(reject_note) <= 500);
do $$
declare
  c text;
begin
  for c in select conname from pg_constraint where conrelid = 'public.ledger_entries'::regclass and contype = 'c'
    and (pg_get_constraintdef(oid) like '%status = ANY%' or pg_get_constraintdef(oid) like '%receipt_no IS NULL%') loop
    execute format('alter table public.ledger_entries drop constraint %I', c);
  end loop;
end $$;
alter table public.ledger_entries
  add constraint ledger_entries_status_check check (status in ('draft', 'pending', 'booked', 'reversed')),
  add constraint ledger_entries_receipt_check check ((status in ('draft', 'pending')) = (receipt_no is null));

-- ---------------------------------------------------------------------------------------------
-- Closed years
-- ---------------------------------------------------------------------------------------------
create table public.ledger_years (
  organization_id uuid not null references public.organizations on delete cascade,
  year integer not null check (year between 2000 and 2100),
  closed_at timestamptz not null default now(),
  closed_by uuid default auth.uid(),
  note text not null default '' check (length(note) <= 500),
  primary key (organization_id, year)
);
alter table public.ledger_years enable row level security;
create policy read on public.ledger_years for select to authenticated using (app.can(organization_id, 'ledger.read'));
create trigger zz_activity after insert or update or delete on public.ledger_years for each row execute function app.log_activity();
-- written only by close_ledger_year / reopen_ledger_year
revoke insert, update, delete on public.ledger_years from authenticated;

create function app.ledger_year_closed(org uuid, y integer) returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.ledger_years where organization_id = org and year = y) $$;
grant execute on function app.ledger_year_closed(uuid, integer) to authenticated, service_role;

-- drafts can not be created or moved into a closed year
create or replace function app.guard_ledger_entry() returns trigger language plpgsql as $$
begin
  if tg_op = 'INSERT' then
    if new.status <> 'draft' and not app.ledger_op() then
      raise exception 'Buchungen entstehen als Entwurf und werden dann gebucht' using errcode = '42501';
    end if;
    if new.status = 'draft' and app.ledger_year_closed(new.organization_id, extract(year from new.entry_date)::integer) then
      raise exception 'Das Jahr % ist abgeschlossen', extract(year from new.entry_date)::integer using errcode = '42501';
    end if;
    return new;
  elsif tg_op = 'DELETE' then
    if old.status <> 'draft' then
      raise exception 'Gebuchte Buchungen werden nicht gelöscht, sondern storniert' using errcode = '42501';
    end if;
    return old;
  end if;
  -- UPDATE
  if app.ledger_op() then
    return new;
  end if;
  if old.status <> 'draft' then
    raise exception 'Gebuchte oder zur Freigabe vorgelegte Buchungen sind festgeschrieben' using errcode = '42501';
  end if;
  if new.status <> 'draft' or new.receipt_no is not null or new.year is not null or new.organization_id <> old.organization_id
     or new.submitted_by is distinct from old.submitted_by or new.approved_by is distinct from old.approved_by then
    raise exception 'Gebucht wird nur über „Buchen“' using errcode = '42501';
  end if;
  if app.ledger_year_closed(new.organization_id, extract(year from new.entry_date)::integer) then
    raise exception 'Das Jahr % ist abgeschlossen', extract(year from new.entry_date)::integer using errcode = '42501';
  end if;
  return new;
end $$;

-- ---------------------------------------------------------------------------------------------
-- Booking: checks (validate), posting (post: number + status booked), and the gate (book: four eyes)
-- ---------------------------------------------------------------------------------------------
create function app.ledger_validate(e public.ledger_entries) returns void language plpgsql security definer set search_path = '' as $$
declare
  total bigint;
begin
  select coalesce(sum(amount_cents), 0) into total from public.ledger_splits where entry_id = e.id;
  if e.kind = 'entry' and total <> e.amount_cents then
    raise exception 'Die Teilbeträge (% Cent) ergeben nicht den Gesamtbetrag (% Cent)', total, e.amount_cents using errcode = '22023';
  end if;
  if e.kind = 'entry' and exists (select 1 from public.ledger_splits where entry_id = e.id and category_id is null and action_id is null and group_id is null) then
    raise exception 'Jeder Teilbetrag braucht eine Kategorie, Aktion oder Gruppe' using errcode = '22023';
  end if;
  if not (select active from public.ledger_accounts where id = e.account_id) then
    raise exception 'Das Konto ist inaktiv' using errcode = '22023';
  end if;
  if app.ledger_year_closed(e.organization_id, extract(year from e.entry_date)::integer) then
    raise exception 'Das Jahr % ist abgeschlossen', extract(year from e.entry_date)::integer using errcode = '22023';
  end if;
end $$;

alter function app.ledger_book(uuid) rename to ledger_post;
create or replace function app.ledger_post(entry uuid) returns integer language plpgsql security definer set search_path = '' as $$
declare
  e public.ledger_entries;
  n integer;
  prev text := coalesce(current_setting('app.ledger_op', true), '');
begin
  select * into e from public.ledger_entries where id = entry for update;
  if not found or e.status not in ('draft', 'pending') then
    raise exception 'Nur Entwürfe und vorgelegte Buchungen lassen sich buchen' using errcode = '22023';
  end if;
  perform app.ledger_validate(e);
  perform set_config('app.ledger_op', 'on', true);
  n := app.ledger_next_no(e.organization_id, extract(year from e.entry_date)::integer);
  update public.ledger_entries set status = 'booked', year = extract(year from entry_date)::integer, receipt_no = n,
    booked_at = now(), booked_by = auth.uid(), reject_note = '' where id = entry;
  perform set_config('app.ledger_op', prev, true);
  return n;
end $$;

-- the gate: booked at once, or - from the limit - submitted for approval; returns {status, receipt_no}
create function app.ledger_book(entry uuid) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  e public.ledger_entries;
  lim bigint;
  prev text := coalesce(current_setting('app.ledger_op', true), '');
begin
  select * into e from public.ledger_entries where id = entry for update;
  if not found or e.status <> 'draft' then
    raise exception 'Nur Entwürfe lassen sich buchen' using errcode = '22023';
  end if;
  perform app.ledger_validate(e);
  select nullif(settings -> 'ledger' ->> 'approval_limit_cents', '')::bigint into lim from public.organizations where id = e.organization_id;
  if e.kind = 'entry' and lim is not null and lim > 0 and e.amount_cents >= lim then
    perform set_config('app.ledger_op', 'on', true);
    update public.ledger_entries set status = 'pending', submitted_by = auth.uid(), submitted_at = now(), reject_note = '' where id = entry;
    perform set_config('app.ledger_op', prev, true);
    perform pg_notify('sms_notify', jsonb_build_object('type', 'ledger_pending', 'entry_id', entry, 'organization_id', e.organization_id, 'by', auth.uid())::text);
    return jsonb_build_object('status', 'pending', 'receipt_no', null);
  end if;
  return jsonb_build_object('status', 'booked', 'receipt_no', app.ledger_post(entry));
end $$;
revoke execute on function app.ledger_validate(public.ledger_entries), app.ledger_post(uuid), app.ledger_book(uuid) from anon, authenticated, public;

create or replace function public.save_ledger_entry(p jsonb, book boolean default false) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  org uuid := (p ->> 'organization_id')::uuid;
  eid uuid := nullif(p ->> 'id', '')::uuid;
  s jsonb;
  res jsonb := jsonb_build_object('status', 'draft', 'receipt_no', null);
begin
  if org is null or not app.can(org, 'ledger.write') then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if eid is null then
    insert into public.ledger_entries (organization_id, account_id, entry_date, direction, amount_cents, text)
    values (org, (p ->> 'account_id')::uuid, (p ->> 'entry_date')::date, p ->> 'direction', (p ->> 'amount_cents')::bigint, p ->> 'text')
    returning id into eid;
  else
    if not exists (select 1 from public.ledger_entries where id = eid and organization_id = org and status = 'draft' and kind = 'entry') then
      raise exception 'Nur Entwürfe lassen sich ändern' using errcode = '42501';
    end if;
    update public.ledger_entries set account_id = (p ->> 'account_id')::uuid, entry_date = (p ->> 'entry_date')::date, direction = p ->> 'direction',
      amount_cents = (p ->> 'amount_cents')::bigint, text = p ->> 'text' where id = eid;
    delete from public.ledger_splits where entry_id = eid;
  end if;
  for s in select * from jsonb_array_elements(coalesce(p -> 'splits', '[]')) loop
    insert into public.ledger_splits (organization_id, entry_id, category_id, action_id, group_id, amount_cents, note)
    values (org, eid, nullif(s ->> 'category_id', '')::uuid, nullif(s ->> 'action_id', '')::uuid, nullif(s ->> 'group_id', '')::uuid,
      (s ->> 'amount_cents')::bigint, coalesce(s ->> 'note', ''));
  end loop;
  if book then
    res := app.ledger_book(eid);
  end if;
  return res || jsonb_build_object('id', eid);
end $$;

drop function public.book_ledger_entry(uuid);
create function public.book_ledger_entry(entry uuid) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  org uuid;
begin
  select organization_id into org from public.ledger_entries where id = entry;
  if org is null or not app.can(org, 'ledger.write') then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  return app.ledger_book(entry);
end $$;

-- transfers and reversals are posted directly
create or replace function public.book_ledger_transfer(org uuid, from_account uuid, to_account uuid, on_date date, cents bigint, note text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  tid uuid := gen_random_uuid();
  a uuid;
  b uuid;
begin
  if not app.can(org, 'ledger.write') then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if from_account = to_account then
    raise exception 'Die Konten müssen verschieden sein' using errcode = '22023';
  end if;
  insert into public.ledger_entries (organization_id, kind, account_id, entry_date, direction, amount_cents, text, transfer_id)
  values (org, 'transfer', from_account, on_date, 'out', cents, note, tid) returning id into a;
  insert into public.ledger_entries (organization_id, kind, account_id, entry_date, direction, amount_cents, text, transfer_id)
  values (org, 'transfer', to_account, on_date, 'in', cents, note, tid) returning id into b;
  return jsonb_build_object('out', app.ledger_post(a), 'in', app.ledger_post(b), 'transfer_id', tid);
end $$;

create or replace function public.reverse_ledger_entry(entry uuid, reason text default '') returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  e public.ledger_entries;
  o public.ledger_entries;
  c uuid;
  new_ids uuid[] := '{}';
  nos integer[] := '{}';
  n integer;
begin
  select * into e from public.ledger_entries where id = entry;
  if not found or not app.can(e.organization_id, 'ledger.write') then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if e.status <> 'booked' or e.reverses_id is not null then
    raise exception 'Nur gebuchte, nicht stornierte Buchungen lassen sich stornieren (ein Storno selbst nicht)' using errcode = '22023';
  end if;
  for o in
    select * from public.ledger_entries where organization_id = e.organization_id and status = 'booked'
      and (id = e.id or (e.transfer_id is not null and transfer_id = e.transfer_id)) order by receipt_no for update
  loop
    perform set_config('app.ledger_op', 'on', true);
    insert into public.ledger_entries (organization_id, kind, account_id, entry_date, direction, amount_cents, text, transfer_id, reverses_id)
    values (o.organization_id, o.kind, o.account_id, current_date, case o.direction when 'in' then 'out' else 'in' end, o.amount_cents,
      left('Storno zu ' || o.year || '-' || lpad(o.receipt_no::text, 4, '0') || case when btrim(reason) <> '' then ': ' || btrim(reason) else '' end, 300),
      case when o.transfer_id is not null then gen_random_uuid() end, o.id)
    returning id into c;
    insert into public.ledger_splits (organization_id, entry_id, category_id, action_id, group_id, amount_cents, note)
    select organization_id, c, category_id, action_id, group_id, amount_cents, note from public.ledger_splits where entry_id = o.id;
    n := app.ledger_post(c);
    update public.ledger_entries set status = 'reversed' where id = o.id;
    perform set_config('app.ledger_op', 'off', true);
    new_ids := new_ids || c;
    nos := nos || n;
  end loop;
  return jsonb_build_object('ids', to_jsonb(new_ids), 'receipt_nos', to_jsonb(nos));
end $$;

-- ---------------------------------------------------------------------------------------------
-- Approval
-- ---------------------------------------------------------------------------------------------
create function public.approve_ledger_entry(entry uuid) returns integer language plpgsql security definer set search_path = '' as $$
declare
  e public.ledger_entries;
  n integer;
begin
  select * into e from public.ledger_entries where id = entry for update;
  if not found or not app.can(e.organization_id, 'ledger.approve') then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if e.status <> 'pending' then
    raise exception 'Diese Buchung wartet nicht auf Freigabe' using errcode = '22023';
  end if;
  if e.submitted_by = auth.uid() then
    raise exception 'Eine zweite Person muss freigeben, nicht dieselbe, die die Buchung vorgelegt hat' using errcode = '42501';
  end if;
  n := app.ledger_post(entry);
  perform set_config('app.ledger_op', 'on', true);
  update public.ledger_entries set approved_by = auth.uid(), approved_at = now() where id = entry;
  perform set_config('app.ledger_op', 'off', true);
  perform pg_notify('sms_notify', jsonb_build_object('type', 'ledger_decided', 'entry_id', entry, 'organization_id', e.organization_id,
    'decision', 'approved', 'to', e.submitted_by, 'by', auth.uid())::text);
  return n;
end $$;

-- back to the draft, with a note (also for the one who submitted it: withdraw)
create function public.reject_ledger_entry(entry uuid, note text default '') returns void language plpgsql security definer set search_path = '' as $$
declare
  e public.ledger_entries;
  own boolean;
begin
  select * into e from public.ledger_entries where id = entry for update;
  if not found then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  own := e.submitted_by = auth.uid();
  if not (app.can(e.organization_id, 'ledger.approve') or (own and app.can(e.organization_id, 'ledger.write'))) then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if e.status <> 'pending' then
    raise exception 'Diese Buchung wartet nicht auf Freigabe' using errcode = '22023';
  end if;
  perform set_config('app.ledger_op', 'on', true);
  update public.ledger_entries set status = 'draft', submitted_by = null, submitted_at = null,
    reject_note = case when own then '' else left(btrim(coalesce(note, '')), 500) end where id = entry;
  perform set_config('app.ledger_op', 'off', true);
  if not own then
    perform pg_notify('sms_notify', jsonb_build_object('type', 'ledger_decided', 'entry_id', entry, 'organization_id', e.organization_id,
      'decision', 'rejected', 'to', e.submitted_by, 'by', auth.uid())::text);
  end if;
end $$;

-- ---------------------------------------------------------------------------------------------
-- Closing and reopening a year
-- ---------------------------------------------------------------------------------------------
create function public.close_ledger_year(org uuid, y integer, note text default '') returns void language plpgsql security definer set search_path = '' as $$
begin
  if not app.can(org, 'ledger.write') then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if y > extract(year from current_date)::integer then
    raise exception 'Ein Jahr, das noch nicht begonnen hat, lässt sich nicht abschließen' using errcode = '22023';
  end if;
  if app.ledger_year_closed(org, y) then
    raise exception 'Das Jahr % ist schon abgeschlossen', y using errcode = '22023';
  end if;
  if exists (select 1 from public.ledger_entries where organization_id = org and status in ('draft', 'pending') and extract(year from entry_date)::integer = y) then
    raise exception 'Im Jahr % gibt es noch Entwürfe oder Buchungen, die auf Freigabe warten', y using errcode = '22023';
  end if;
  insert into public.ledger_years (organization_id, year, note) values (org, y, left(coalesce(note, ''), 500));
end $$;

create function public.reopen_ledger_year(org uuid, y integer, reason text) returns void language plpgsql security definer set search_path = '' as $$
begin
  if not app.can(org, 'ledger.approve') then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if coalesce(btrim(reason), '') = '' then
    raise exception 'Bitte einen Grund angeben' using errcode = '22023';
  end if;
  -- the reason is written to the activity log with the change
  perform set_config('app.activity_note', left(btrim(reason), 500), true);
  delete from public.ledger_years where organization_id = org and year = y;
end $$;

revoke execute on function public.book_ledger_entry(uuid), public.approve_ledger_entry(uuid), public.reject_ledger_entry(uuid, text),
  public.close_ledger_year(uuid, integer, text), public.reopen_ledger_year(uuid, integer, text) from anon, public;
grant execute on function public.book_ledger_entry(uuid), public.approve_ledger_entry(uuid), public.reject_ledger_entry(uuid, text),
  public.close_ledger_year(uuid, integer, text), public.reopen_ledger_year(uuid, integer, text) to authenticated;
