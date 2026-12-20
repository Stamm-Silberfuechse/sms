-- Kassenbuch, Haushaltsplan (issue #309): planned amounts per year, category and (optionally) group/Stufe, for income or expenses.
-- A line without a group is the plan for the whole category; a line with a group is the plan of that group within the category.
-- The plan can be edited until the year is closed. The actuals come from the booked splits (reversed originals cancel against their reversals).

create table public.ledger_budgets (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations on delete cascade,
  year integer not null check (year between 2000 and 2100),
  category_id uuid not null,
  group_id uuid,
  direction text not null check (direction in ('in', 'out')),
  planned_cents bigint not null check (planned_cents >= 0),
  note text not null default '' check (length(note) <= 300),
  created_at timestamptz not null default now(),
  created_by uuid default auth.uid(),
  updated_at timestamptz,
  updated_by uuid,
  foreign key (organization_id, category_id) references public.ledger_categories (organization_id, id) on delete restrict,
  foreign key (organization_id, group_id) references public.groups (organization_id, id) on delete restrict
);
create unique index ledger_budgets_line on public.ledger_budgets (organization_id, year, category_id, group_id, direction) nulls not distinct;

create function app.guard_ledger_budget() returns trigger language plpgsql as $$
declare
  r public.ledger_budgets := case when tg_op = 'DELETE' then old else new end;
begin
  if app.ledger_year_closed(r.organization_id, r.year) then
    raise exception 'Das Jahr % ist abgeschlossen; der Haushaltsplan ist gesperrt', r.year using errcode = '42501';
  end if;
  if tg_op = 'UPDATE' and (new.year <> old.year or new.organization_id <> old.organization_id) and app.ledger_year_closed(old.organization_id, old.year) then
    raise exception 'Das Jahr % ist abgeschlossen; der Haushaltsplan ist gesperrt', old.year using errcode = '42501';
  end if;
  return r;
end $$;
create trigger guard before insert or update or delete on public.ledger_budgets for each row execute function app.guard_ledger_budget();
create trigger touch before update on public.ledger_budgets for each row execute function app.touch();
alter table public.ledger_budgets enable row level security;
create policy read on public.ledger_budgets for select to authenticated using (app.can(organization_id, 'ledger.read'));
create policy write on public.ledger_budgets for all to authenticated
  using (app.can(organization_id, 'ledger.write')) with check (app.can(organization_id, 'ledger.write'));
create trigger zz_activity after insert or update or delete on public.ledger_budgets for each row execute function app.log_activity();

-- what was booked in a year, per category, group and direction (by the date of the booking)
create function public.ledger_budget_actuals(org uuid, y integer)
returns table (category_id uuid, group_id uuid, direction text, actual_cents bigint)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not app.can(org, 'ledger.read') then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  return query
    select s.category_id, s.group_id, e.direction, sum(s.amount_cents)::bigint
    from public.ledger_splits s join public.ledger_entries e on e.id = s.entry_id and e.status in ('booked', 'reversed')
    where s.organization_id = org and extract(year from e.entry_date)::integer = y and e.kind = 'entry'
    group by s.category_id, s.group_id, e.direction;
end $$;

-- takes over the lines of another year's plan that this year does not have yet
create function public.copy_ledger_budget(org uuid, from_year integer, to_year integer) returns integer
language plpgsql security definer set search_path = '' as $$
declare
  n integer;
begin
  if not app.can(org, 'ledger.write') then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if from_year = to_year then
    raise exception 'Die Jahre müssen verschieden sein' using errcode = '22023';
  end if;
  if app.ledger_year_closed(org, to_year) then
    raise exception 'Das Jahr % ist abgeschlossen; der Haushaltsplan ist gesperrt', to_year using errcode = '42501';
  end if;
  insert into public.ledger_budgets (organization_id, year, category_id, group_id, direction, planned_cents, note)
  select b.organization_id, to_year, b.category_id, b.group_id, b.direction, b.planned_cents, b.note
  from public.ledger_budgets b where b.organization_id = org and b.year = from_year
  on conflict do nothing;
  get diagnostics n = row_count;
  return n;
end $$;

revoke execute on function public.ledger_budget_actuals(uuid, integer), public.copy_ledger_budget(uuid, integer, integer) from anon, public;
grant execute on function public.ledger_budget_actuals(uuid, integer), public.copy_ledger_budget(uuid, integer, integer) to authenticated;
