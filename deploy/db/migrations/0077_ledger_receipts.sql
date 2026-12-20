-- Kassenbuch, Belege (issue #304): receipts (PDF, JPEG, PNG, WebP) attached to bookings. The files are encrypted by sms-api (vault.js) and stored
-- in the private bucket "ledger" (<organization>/<entry>/<receipt id>); this table is the directory. Several files per booking.
-- Receipts can be added to any booking (also after booking), but removed only while the booking is a draft. Receipts are kept for ten years:
-- retain_until is the end of the tenth year after the booking date.

create table public.ledger_receipts (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  entry_id uuid not null,
  name text not null check (length(btrim(name)) between 1 and 160),
  mime_type text not null check (mime_type in ('application/pdf', 'image/jpeg', 'image/png', 'image/webp')),
  size bigint not null check (size > 0),
  storage_path text not null,
  retain_until date,
  created_at timestamptz not null default now(),
  created_by uuid default auth.uid(),
  unique (organization_id, id),
  foreign key (organization_id, entry_id) references public.ledger_entries (organization_id, id) on delete cascade
);
create index ledger_receipts_entry on public.ledger_receipts (entry_id);

create function app.guard_ledger_receipt() returns trigger language plpgsql as $$
declare
  st text;
  d date;
begin
  if tg_op = 'INSERT' then
    select entry_date into d from public.ledger_entries where id = new.entry_id;
    new.retain_until := make_date(extract(year from d)::integer + 10, 12, 31);
    return new;
  elsif tg_op = 'UPDATE' then
    raise exception 'Belege werden nicht geändert' using errcode = '42501';
  end if;
  -- DELETE: only while the booking is a draft (when the draft itself is deleted its entry is gone already)
  select status into st from public.ledger_entries where id = old.entry_id;
  if st is not null and st <> 'draft' then
    raise exception 'Belege gebuchter Buchungen werden aufbewahrt und nicht gelöscht' using errcode = '42501';
  end if;
  return old;
end $$;
create trigger guard before insert or update or delete on public.ledger_receipts for each row execute function app.guard_ledger_receipt();

alter table public.ledger_receipts enable row level security;
create policy read on public.ledger_receipts for select to authenticated using (app.can(organization_id, 'ledger.read'));
create policy write on public.ledger_receipts for all to authenticated
  using (app.can(organization_id, 'ledger.write')) with check (app.can(organization_id, 'ledger.write'));
create trigger zz_activity after insert or update or delete on public.ledger_receipts for each row execute function app.log_activity();

insert into storage.buckets (id, name, public) values ('ledger', 'ledger', false) on conflict (id) do nothing;

-- objects in "ledger" no row refers to any more (e.g. after a draft was deleted): for the cleanup in Verwaltung → Dateien
create function app.ledger_orphans(org uuid) returns table (name text, size bigint, created_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select o.name, coalesce((o.metadata ->> 'size')::bigint, 0), o.created_at
  from storage.objects o
  where o.bucket_id = 'ledger' and split_part(o.name, '/', 1) = org::text
    and not exists (select 1 from public.ledger_receipts f where f.organization_id = org and f.storage_path = o.name)
$$;
revoke execute on function app.ledger_orphans(uuid) from anon, authenticated, public;
grant execute on function app.ledger_orphans(uuid) to service_role;
