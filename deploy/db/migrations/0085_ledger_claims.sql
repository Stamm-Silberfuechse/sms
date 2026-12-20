-- Kassenbuch, Auslagenerstattung (issue #311): members and leaders hand in money they spent (with receipts, also photos from the phone), the
-- treasury checks, a second person approves, the treasurer pays; paying creates the booking with the receipts attached.
--   submitted -> checked (ledger.write) -> approved (ledger.approve) -> paid (ledger.write, creates the booking)
--   rejected from any open state (ledger.write or ledger.approve, with a reason); the claimant can withdraw while it is only submitted.
-- Nobody checks, approves or pays their own claim. The bank details (holder, IBAN) are encrypted by sms-api and only read by ledger.write.
-- Who may hand in: roles with ledger.submit, the treasury roles and leaders of a group.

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
    'ledger.read', 'ledger.write', 'ledger.approve', 'ledger.submit'
  ]::text[] $$;

create function app.can_submit_claims(org uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select app.can(org, 'ledger.submit') or app.can(org, 'ledger.write') or app.can(org, 'ledger.approve')
      or exists (select 1 from public.groups g where g.organization_id = org and g.id in (select app.led_group_ids())) $$;
grant execute on function app.can_submit_claims(uuid) to authenticated, service_role;

create table public.ledger_claims (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations on delete cascade,
  created_by uuid not null default auth.uid(),
  claimant_name text not null default '',
  title text not null check (length(btrim(title)) between 1 and 160),
  amount_cents bigint not null check (amount_cents > 0),
  expense_date date not null,
  category_id uuid,
  action_id uuid,
  note text not null default '' check (length(note) <= 1000),
  bank_enc text not null default '' check (app.is_sealed(bank_enc)),          -- {holder, iban}, encrypted by sms-api
  status text not null default 'submitted' check (status in ('submitted', 'checked', 'approved', 'rejected', 'paid')),
  status_note text not null default '' check (length(status_note) <= 500),
  checked_by uuid, checked_at timestamptz,
  approved_by uuid, approved_at timestamptz,
  paid_by uuid, paid_at timestamptz,
  entry_id uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz,
  unique (organization_id, id),
  foreign key (organization_id, category_id) references public.ledger_categories (organization_id, id) on delete restrict,
  foreign key (organization_id, action_id) references public.ledger_actions (organization_id, id) on delete restrict,
  foreign key (organization_id, entry_id) references public.ledger_entries (organization_id, id) on delete restrict
);
create index ledger_claims_org on public.ledger_claims (organization_id, created_at desc);
create index ledger_claims_own on public.ledger_claims (created_by);

create function app.ledger_claimant() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  new.claimant_name := coalesce((select coalesce(nullif(btrim(a.name), ''), a.email) from public.accounts a where a.id = new.created_by), '');
  return new;
end $$;
create trigger claimant before insert on public.ledger_claims for each row execute function app.ledger_claimant();

alter table public.ledger_claims enable row level security;
create policy read on public.ledger_claims for select to authenticated using (app.can(organization_id, 'ledger.read') or created_by = auth.uid());
create policy submit on public.ledger_claims for insert to authenticated
  with check (created_by = auth.uid() and status = 'submitted' and app.can_submit_claims(organization_id));
create trigger zz_activity after insert or update or delete on public.ledger_claims for each row execute function app.log_activity();
-- changes only through the functions below
revoke update, delete on public.ledger_claims from authenticated;

-- ---------------------------------------------------------------------------------------------
-- receipts of a claim (until it is paid; then they belong to the booking)
-- ---------------------------------------------------------------------------------------------
alter table public.ledger_receipts alter column entry_id drop not null;
alter table public.ledger_receipts add column claim_id uuid;
alter table public.ledger_receipts add constraint ledger_receipts_owner check ((entry_id is null) <> (claim_id is null));
alter table public.ledger_receipts
  add foreign key (organization_id, claim_id) references public.ledger_claims (organization_id, id) on delete cascade;
create index ledger_receipts_claim on public.ledger_receipts (claim_id) where claim_id is not null;

create or replace function app.guard_ledger_receipt() returns trigger language plpgsql as $$
declare
  st text;
  d date;
begin
  if tg_op = 'INSERT' then
    if new.entry_id is not null then
      select entry_date into d from public.ledger_entries where id = new.entry_id;
      new.retain_until := make_date(extract(year from d)::integer + 10, 12, 31);
    end if;
    return new;
  elsif tg_op = 'UPDATE' then
    -- only paying a claim moves its receipts to the booking
    if not app.ledger_op() then
      raise exception 'Belege werden nicht geändert' using errcode = '42501';
    end if;
    return new;
  end if;
  -- DELETE: a booking's receipts are kept; a claim's only while it is submitted (when the claim itself goes, its row is gone already)
  if old.entry_id is not null then
    select status into st from public.ledger_entries where id = old.entry_id;
    if st is not null and st <> 'draft' then
      raise exception 'Belege gebuchter Buchungen werden aufbewahrt und nicht gelöscht' using errcode = '42501';
    end if;
  else
    select status into st from public.ledger_claims where id = old.claim_id;
    if st is not null and st <> 'submitted' then
      raise exception 'Belege einer Auslage werden nach der Einreichung nicht mehr gelöscht' using errcode = '42501';
    end if;
  end if;
  return old;
end $$;

create policy claim_read on public.ledger_receipts for select to authenticated
  using (claim_id is not null and exists (select 1 from public.ledger_claims c where c.id = claim_id and c.created_by = auth.uid()));
create policy claim_insert on public.ledger_receipts for insert to authenticated
  with check (claim_id is not null and exists (select 1 from public.ledger_claims c where c.id = claim_id and c.created_by = auth.uid() and c.status = 'submitted'));
create policy claim_delete on public.ledger_receipts for delete to authenticated
  using (claim_id is not null and exists (select 1 from public.ledger_claims c where c.id = claim_id and c.created_by = auth.uid() and c.status = 'submitted'));

-- ---------------------------------------------------------------------------------------------
-- workflow
-- ---------------------------------------------------------------------------------------------
create function app.ledger_claim_notify(c public.ledger_claims) returns void language sql as $$
  select pg_notify('sms_notify', jsonb_build_object('type', 'ledger_claim', 'claim_id', c.id, 'status', c.status, 'organization_id', c.organization_id,
    'to', c.created_by, 'by', auth.uid())::text) $$;

-- a new claim announces itself (the app calls this after the receipts are uploaded)
create function public.announce_ledger_claim(claim uuid) returns void language plpgsql security definer set search_path = '' as $$
declare
  c public.ledger_claims;
begin
  select * into c from public.ledger_claims where id = claim and created_by = auth.uid() and status = 'submitted';
  if not found then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  perform app.ledger_claim_notify(c);
end $$;

create function public.check_ledger_claim(claim uuid, category uuid default null, action uuid default null) returns void
language plpgsql security definer set search_path = '' as $$
declare
  c public.ledger_claims;
begin
  select * into c from public.ledger_claims where id = claim for update;
  if not found or not app.can(c.organization_id, 'ledger.write') then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if c.created_by = auth.uid() then
    raise exception 'Eine eigene Auslage prüft eine andere Person' using errcode = '42501';
  end if;
  if c.status <> 'submitted' then
    raise exception 'Diese Auslage wartet nicht auf die Prüfung' using errcode = '22023';
  end if;
  update public.ledger_claims set status = 'checked', checked_by = auth.uid(), checked_at = now(),
    category_id = coalesce(category, category_id), action_id = coalesce(action, action_id), updated_at = now() where id = claim returning * into c;
  perform app.ledger_claim_notify(c);
end $$;

create function public.approve_ledger_claim(claim uuid) returns void language plpgsql security definer set search_path = '' as $$
declare
  c public.ledger_claims;
begin
  select * into c from public.ledger_claims where id = claim for update;
  if not found or not app.can(c.organization_id, 'ledger.approve') then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if c.created_by = auth.uid() then
    raise exception 'Eine eigene Auslage genehmigt eine andere Person' using errcode = '42501';
  end if;
  if c.status <> 'checked' then
    raise exception 'Diese Auslage ist nicht geprüft' using errcode = '22023';
  end if;
  update public.ledger_claims set status = 'approved', approved_by = auth.uid(), approved_at = now(), updated_at = now() where id = claim returning * into c;
  perform app.ledger_claim_notify(c);
end $$;

create function public.reject_ledger_claim(claim uuid, note text default '') returns void language plpgsql security definer set search_path = '' as $$
declare
  c public.ledger_claims;
begin
  select * into c from public.ledger_claims where id = claim for update;
  if not found or not (app.can(c.organization_id, 'ledger.write') or app.can(c.organization_id, 'ledger.approve')) then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if c.created_by = auth.uid() then
    raise exception 'Eine eigene Auslage entscheidet eine andere Person' using errcode = '42501';
  end if;
  if c.status not in ('submitted', 'checked', 'approved') then
    raise exception 'Diese Auslage ist schon abgeschlossen' using errcode = '22023';
  end if;
  update public.ledger_claims set status = 'rejected', status_note = left(btrim(coalesce(reject_ledger_claim.note, '')), 500), updated_at = now() where id = claim returning * into c;
  perform app.ledger_claim_notify(c);
end $$;

create function public.withdraw_ledger_claim(claim uuid) returns void language plpgsql security definer set search_path = '' as $$
begin
  delete from public.ledger_claims where id = claim and created_by = auth.uid() and status = 'submitted';
  if not found then
    raise exception 'Nur eine eingereichte Auslage lässt sich zurückziehen' using errcode = '22023';
  end if;
end $$;

-- paying: the booking (draft -> booked, or submitted for approval when it is over the limit) with the claim's receipts
create function public.pay_ledger_claim(claim uuid, account uuid, on_date date) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  c public.ledger_claims;
  eid uuid;
  res jsonb;
begin
  select * into c from public.ledger_claims where id = claim for update;
  if not found or not app.can(c.organization_id, 'ledger.write') then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if c.created_by = auth.uid() then
    raise exception 'Eine eigene Auslage erstattet eine andere Person' using errcode = '42501';
  end if;
  if c.status <> 'approved' then
    raise exception 'Diese Auslage ist nicht genehmigt' using errcode = '22023';
  end if;
  if c.category_id is null and c.action_id is null then
    raise exception 'Bitte zuerst eine Kategorie oder Aktion zuordnen (beim Prüfen)' using errcode = '22023';
  end if;
  insert into public.ledger_entries (organization_id, account_id, entry_date, direction, amount_cents, text)
  values (c.organization_id, account, on_date, 'out', c.amount_cents, left('Erstattung: ' || c.title || ' (' || c.claimant_name || ')', 300)) returning id into eid;
  insert into public.ledger_splits (organization_id, entry_id, category_id, action_id, amount_cents)
  values (c.organization_id, eid, c.category_id, c.action_id, c.amount_cents);
  perform set_config('app.ledger_op', 'on', true);
  update public.ledger_receipts set entry_id = eid, claim_id = null, retain_until = make_date(extract(year from on_date)::integer + 10, 12, 31) where claim_id = claim;
  perform set_config('app.ledger_op', 'off', true);
  res := app.ledger_book(eid);
  update public.ledger_claims set status = 'paid', paid_by = auth.uid(), paid_at = now(), entry_id = eid, updated_at = now() where id = claim returning * into c;
  perform app.ledger_claim_notify(c);
  return res || jsonb_build_object('entry_id', eid);
end $$;

-- what the form offers: names of the categories and of the open actions (the claimant needs no ledger rights for this)
create function public.claim_options(org uuid) returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not app.can_submit_claims(org) then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  return jsonb_build_object(
    'categories', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'name', name) order by name) from public.ledger_categories where organization_id = org and active), '[]'),
    'actions', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'name', name) order by name) from public.ledger_actions where organization_id = org and status = 'offen'), '[]'));
end $$;

revoke execute on function app.ledger_claim_notify(public.ledger_claims) from anon, authenticated, public;
revoke execute on function public.announce_ledger_claim(uuid), public.check_ledger_claim(uuid, uuid, uuid), public.approve_ledger_claim(uuid),
  public.reject_ledger_claim(uuid, text), public.withdraw_ledger_claim(uuid), public.pay_ledger_claim(uuid, uuid, date), public.claim_options(uuid) from anon, public;
grant execute on function public.announce_ledger_claim(uuid), public.check_ledger_claim(uuid, uuid, uuid), public.approve_ledger_claim(uuid),
  public.reject_ledger_claim(uuid, text), public.withdraw_ledger_claim(uuid), public.pay_ledger_claim(uuid, uuid, date), public.claim_options(uuid) to authenticated;

-- the dashboard counts open claims
create or replace function public.ledger_open_points(org uuid) returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not app.can(org, 'ledger.read') then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  return jsonb_build_object(
    'no_receipt', (select count(*) from public.ledger_entries e
                   where e.organization_id = org and e.status = 'booked' and e.kind = 'entry' and e.reverses_id is null
                     and not exists (select 1 from public.ledger_receipts r where r.entry_id = e.id)),
    'pending_approval', (select count(*) from public.ledger_entries e where e.organization_id = org and e.status = 'pending'),
    'drafts', (select count(*) from public.ledger_entries e where e.organization_id = org and e.status = 'draft'),
    'templates_due', (select count(*) from public.ledger_templates t where t.organization_id = org and t.active and t.next_due <= current_date),
    'claims_open', (select count(*) from public.ledger_claims c where c.organization_id = org and c.status in ('submitted', 'checked', 'approved')));
end $$;
