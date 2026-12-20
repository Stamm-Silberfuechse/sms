-- Kassenbuch, Buchungen (issue #303). A booking (ledger_entries) belongs to one account and has one or more splits (ledger_splits),
-- each assigned to a category, an action/trip and/or a group (cost center). Money is whole cents.
--   draft      editable and deletable, no receipt number yet (drafts never use up a number)
--   booked     frozen: the database refuses every change; corrections are made by a reversal (storno), which books the opposite
--              entry and marks the original as reversed
--   reversed   the original of a reversal (kept, never deleted)
-- Receipt numbers are continuous per organization and year and are given only when booking. Direction: in = income, out = expense.
-- Transfers between accounts are two linked bookings (same transfer_id), so the total balance stays the same.
-- Booking, reversing and transfers go through functions (the checks and the numbering live in the database); every change is in the activity log.

create table app.ledger_counters (
  organization_id uuid not null references public.organizations on delete cascade,
  year integer not null,
  last_no integer not null default 0,
  primary key (organization_id, year)
);

create table public.ledger_entries (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations on delete cascade,
  kind text not null default 'entry' check (kind in ('entry', 'transfer')),
  account_id uuid not null,
  entry_date date not null,
  direction text not null check (direction in ('in', 'out')),
  amount_cents bigint not null check (amount_cents > 0),
  text text not null check (length(btrim(text)) between 1 and 300),
  status text not null default 'draft' check (status in ('draft', 'booked', 'reversed')),
  year integer,                                   -- of the date, set when booking
  receipt_no integer,                             -- continuous per organization and year, set when booking
  reverses_id uuid,                               -- this entry is the reversal of that one
  transfer_id uuid,                               -- both sides of a transfer share it
  booked_at timestamptz,
  booked_by uuid,
  created_at timestamptz not null default now(),
  created_by uuid default auth.uid(),
  updated_at timestamptz,
  updated_by uuid,
  unique (organization_id, id),
  unique (organization_id, year, receipt_no),
  foreign key (organization_id, account_id) references public.ledger_accounts (organization_id, id) on delete restrict,
  foreign key (organization_id, reverses_id) references public.ledger_entries (organization_id, id) on delete restrict,
  check ((status = 'draft') = (receipt_no is null))
);
create index ledger_entries_org_date on public.ledger_entries (organization_id, entry_date desc);
create index ledger_entries_account on public.ledger_entries (account_id, entry_date);
create index ledger_entries_transfer on public.ledger_entries (transfer_id) where transfer_id is not null;

create table public.ledger_splits (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  entry_id uuid not null,
  category_id uuid,
  action_id uuid,
  group_id uuid,                                  -- cost center: group or Stufe
  amount_cents bigint not null check (amount_cents > 0),
  note text not null default '' check (length(note) <= 300),
  created_at timestamptz not null default now(),
  created_by uuid default auth.uid(),
  foreign key (organization_id, entry_id) references public.ledger_entries (organization_id, id) on delete cascade,
  foreign key (organization_id, category_id) references public.ledger_categories (organization_id, id) on delete restrict,
  foreign key (organization_id, action_id) references public.ledger_actions (organization_id, id) on delete restrict,
  foreign key (organization_id, group_id) references public.groups (organization_id, id) on delete restrict
);
create index ledger_splits_entry on public.ledger_splits (entry_id);
create index ledger_splits_action on public.ledger_splits (action_id) where action_id is not null;

-- ---------------------------------------------------------------------------------------------
-- Freezing: only the functions below (they set app.ledger_op) may book or change a booked entry
-- ---------------------------------------------------------------------------------------------
create function app.ledger_op() returns boolean language sql stable as $$ select coalesce(current_setting('app.ledger_op', true), '') = 'on' $$;

create function app.guard_ledger_entry() returns trigger language plpgsql as $$
begin
  if tg_op = 'INSERT' then
    if new.status <> 'draft' and not app.ledger_op() then
      raise exception 'Buchungen entstehen als Entwurf und werden dann gebucht' using errcode = '42501';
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
    raise exception 'Gebuchte Buchungen sind festgeschrieben; bitte stornieren' using errcode = '42501';
  end if;
  if new.status <> 'draft' or new.receipt_no is not null or new.year is not null or new.organization_id <> old.organization_id then
    raise exception 'Gebucht wird nur über „Buchen“' using errcode = '42501';
  end if;
  return new;
end $$;
create trigger guard before insert or update or delete on public.ledger_entries for each row execute function app.guard_ledger_entry();

create function app.guard_ledger_split() returns trigger language plpgsql as $$
declare
  st text;
begin
  if app.ledger_op() then
    return coalesce(new, old);
  end if;
  select status into st from public.ledger_entries where id = coalesce(new.entry_id, old.entry_id);
  -- no entry any more: the draft is being deleted (cascade)
  if st is not null and st <> 'draft' then
    raise exception 'Die Aufteilung einer gebuchten Buchung ist festgeschrieben' using errcode = '42501';
  end if;
  return coalesce(new, old);
end $$;
create trigger guard before insert or update or delete on public.ledger_splits for each row execute function app.guard_ledger_split();
create trigger touch before update on public.ledger_entries for each row execute function app.touch();

alter table public.ledger_entries enable row level security;
alter table public.ledger_splits enable row level security;
create policy read on public.ledger_entries for select to authenticated using (app.can(organization_id, 'ledger.read'));
create policy write on public.ledger_entries for all to authenticated
  using (app.can(organization_id, 'ledger.write')) with check (app.can(organization_id, 'ledger.write'));
create policy read on public.ledger_splits for select to authenticated using (app.can(organization_id, 'ledger.read'));
create policy write on public.ledger_splits for all to authenticated
  using (app.can(organization_id, 'ledger.write')) with check (app.can(organization_id, 'ledger.write'));
create trigger zz_activity after insert or update or delete on public.ledger_entries for each row execute function app.log_activity();
create trigger zz_activity after insert or update or delete on public.ledger_splits for each row execute function app.log_activity();

-- ---------------------------------------------------------------------------------------------
-- Booking
-- ---------------------------------------------------------------------------------------------
create function app.ledger_next_no(org uuid, y integer) returns integer language sql security definer set search_path = '' as $$
  insert into app.ledger_counters as c (organization_id, year, last_no) values (org, y, 1)
  on conflict (organization_id, year) do update set last_no = c.last_no + 1
  returning last_no $$;

-- books a draft: checks the splits, gives the next receipt number
create function app.ledger_book(entry uuid) returns integer language plpgsql security definer set search_path = '' as $$
declare
  e public.ledger_entries;
  total bigint;
  n integer;
  prev text := coalesce(current_setting('app.ledger_op', true), '');
begin
  select * into e from public.ledger_entries where id = entry for update;
  if not found or e.status <> 'draft' then
    raise exception 'Nur Entwürfe lassen sich buchen' using errcode = '22023';
  end if;
  select coalesce(sum(amount_cents), 0) into total from public.ledger_splits where entry_id = entry;
  if e.kind = 'entry' and total <> e.amount_cents then
    raise exception 'Die Teilbeträge (% Cent) ergeben nicht den Gesamtbetrag (% Cent)', total, e.amount_cents using errcode = '22023';
  end if;
  if e.kind = 'entry' and exists (select 1 from public.ledger_splits where entry_id = entry and category_id is null and action_id is null and group_id is null) then
    raise exception 'Jeder Teilbetrag braucht eine Kategorie, Aktion oder Gruppe' using errcode = '22023';
  end if;
  if e.kind = 'entry' and total = 0 then
    raise exception 'Die Buchung hat keine Aufteilung' using errcode = '22023';
  end if;
  if not (select active from public.ledger_accounts where id = e.account_id) then
    raise exception 'Das Konto ist inaktiv' using errcode = '22023';
  end if;
  perform set_config('app.ledger_op', 'on', true);
  n := app.ledger_next_no(e.organization_id, extract(year from e.entry_date)::integer);
  update public.ledger_entries set status = 'booked', year = extract(year from entry_date)::integer, receipt_no = n,
    booked_at = now(), booked_by = auth.uid() where id = entry;
  perform set_config('app.ledger_op', prev, true);
  return n;
end $$;
revoke execute on function app.ledger_next_no(uuid, integer), app.ledger_book(uuid) from anon, authenticated, public;

-- saves a draft with its splits in one go (and books it when asked); p: {id?, organization_id, account_id, entry_date, direction, amount_cents, text,
-- splits: [{category_id?, action_id?, group_id?, amount_cents, note?}]}. Returns {id, receipt_no}.
create function public.save_ledger_entry(p jsonb, book boolean default false) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  org uuid := (p ->> 'organization_id')::uuid;
  eid uuid := nullif(p ->> 'id', '')::uuid;
  s jsonb;
  no integer;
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
    no := app.ledger_book(eid);
  end if;
  return jsonb_build_object('id', eid, 'receipt_no', no);
end $$;

-- books a saved draft
create function public.book_ledger_entry(entry uuid) returns integer language plpgsql security definer set search_path = '' as $$
declare
  org uuid;
begin
  select organization_id into org from public.ledger_entries where id = entry;
  if org is null or not app.can(org, 'ledger.write') then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  return app.ledger_book(entry);
end $$;

-- transfer between two accounts (e.g. a deposit): an expense on the one, an income on the other, same date, number each
create function public.book_ledger_transfer(org uuid, from_account uuid, to_account uuid, on_date date, cents bigint, note text)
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
  return jsonb_build_object('out', app.ledger_book(a), 'in', app.ledger_book(b), 'transfer_id', tid);
end $$;

-- reversal: books the opposite entry (with the same splits) and marks the original as reversed; both sides of a transfer together
create function public.reverse_ledger_entry(entry uuid, reason text default '') returns jsonb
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
    n := app.ledger_book(c);
    update public.ledger_entries set status = 'reversed' where id = o.id;
    perform set_config('app.ledger_op', 'off', true);
    new_ids := new_ids || c;
    nos := nos || n;
  end loop;
  return jsonb_build_object('ids', to_jsonb(new_ids), 'receipt_nos', to_jsonb(nos));
end $$;

-- likely duplicates of a planned booking: same date, amount and text (any account), for the warning in the form
create function public.ledger_find_duplicates(org uuid, on_date date, cents bigint, note text, except_id uuid default null)
returns setof public.ledger_entries language sql stable set search_path = '' as $$
  select * from public.ledger_entries e
  where e.organization_id = org and e.entry_date = on_date and e.amount_cents = cents and lower(btrim(e.text)) = lower(btrim(note))
    and e.status <> 'reversed' and e.id is distinct from except_id and e.reverses_id is null $$;

revoke execute on function public.save_ledger_entry(jsonb, boolean), public.book_ledger_entry(uuid),
  public.book_ledger_transfer(uuid, uuid, uuid, date, bigint, text), public.reverse_ledger_entry(uuid, text),
  public.ledger_find_duplicates(uuid, date, bigint, text, uuid) from anon, public;
grant execute on function public.save_ledger_entry(jsonb, boolean), public.book_ledger_entry(uuid),
  public.book_ledger_transfer(uuid, uuid, uuid, date, bigint, text), public.reverse_ledger_entry(uuid, text),
  public.ledger_find_duplicates(uuid, date, bigint, text, uuid) to authenticated;
