-- Kassenbuch (issue #305): a reopened year stays in the table with who reopened it and why (instead of the row being deleted); closing it again
-- updates the row. "Closed" means: reopened_at is empty.
alter table public.ledger_years
  add column reopened_at timestamptz, add column reopened_by uuid, add column reopen_note text not null default '' check (length(reopen_note) <= 500);

create or replace function app.ledger_year_closed(org uuid, y integer) returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.ledger_years where organization_id = org and year = y and reopened_at is null) $$;

create or replace function public.close_ledger_year(org uuid, y integer, note text default '') returns void language plpgsql security definer set search_path = '' as $$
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
  insert into public.ledger_years (organization_id, year, note) values (org, y, left(coalesce(note, ''), 500))
  on conflict (organization_id, year) do update set closed_at = now(), closed_by = auth.uid(), note = excluded.note,
    reopened_at = null, reopened_by = null, reopen_note = '';
end $$;

create or replace function public.reopen_ledger_year(org uuid, y integer, reason text) returns void language plpgsql security definer set search_path = '' as $$
begin
  if not app.can(org, 'ledger.approve') then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if coalesce(btrim(reason), '') = '' then
    raise exception 'Bitte einen Grund angeben' using errcode = '22023';
  end if;
  if not app.ledger_year_closed(org, y) then
    raise exception 'Das Jahr % ist nicht abgeschlossen', y using errcode = '22023';
  end if;
  update public.ledger_years set reopened_at = now(), reopened_by = auth.uid(), reopen_note = left(btrim(reason), 500)
  where organization_id = org and year = y;
end $$;
