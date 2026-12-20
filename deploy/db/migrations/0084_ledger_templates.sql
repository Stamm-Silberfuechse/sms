-- Kassenbuch, wiederkehrende Buchungen (issue #310): templates (e.g. insurance, rent) with an interval. A template never books anything: when it is due,
-- generate_ledger_drafts() creates a draft (with its assignment) that the treasurer checks and books. The dashboard "Offene Punkte" reminds of due templates.

create table public.ledger_templates (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations on delete cascade,
  name text not null check (length(btrim(name)) between 1 and 120),
  account_id uuid not null,
  direction text not null check (direction in ('in', 'out')),
  amount_cents bigint not null check (amount_cents > 0),
  text text not null check (length(btrim(text)) between 1 and 300),
  category_id uuid not null,
  action_id uuid,
  group_id uuid,
  period text not null check (period in ('monthly', 'quarterly', 'yearly')),
  anchor_day integer not null check (anchor_day between 1 and 31),     -- the day of the month it falls on (clamped in short months)
  next_due date not null,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  created_by uuid default auth.uid(),
  updated_at timestamptz,
  updated_by uuid,
  unique (organization_id, id),
  foreign key (organization_id, account_id) references public.ledger_accounts (organization_id, id) on delete restrict,
  foreign key (organization_id, category_id) references public.ledger_categories (organization_id, id) on delete restrict,
  foreign key (organization_id, action_id) references public.ledger_actions (organization_id, id) on delete restrict,
  foreign key (organization_id, group_id) references public.groups (organization_id, id) on delete restrict
);
create trigger touch before update on public.ledger_templates for each row execute function app.touch();
alter table public.ledger_templates enable row level security;
create policy read on public.ledger_templates for select to authenticated using (app.can(organization_id, 'ledger.read'));
create policy write on public.ledger_templates for all to authenticated
  using (app.can(organization_id, 'ledger.write')) with check (app.can(organization_id, 'ledger.write'));
create trigger zz_activity after insert or update or delete on public.ledger_templates for each row execute function app.log_activity();

-- the due date after d: the same day of the month (clamped), one period later
create function app.ledger_next_due(d date, period text, anchor integer) returns date language sql immutable as $$
  select (first_of + (least(anchor, extract(day from (first_of + interval '1 month - 1 day'))::integer) - 1))::date
  from (select (date_trunc('month', d) + case period when 'monthly' then interval '1 month' when 'quarterly' then interval '3 months' else interval '1 year' end)::date as first_of) m $$;

-- creates a draft for every period of every active template that is due (up to today; at most 24 per template); returns how many
create function public.generate_ledger_drafts(org uuid) returns integer language plpgsql security definer set search_path = '' as $$
declare
  t public.ledger_templates;
  made integer := 0;
  n integer;
  d date;
begin
  if not app.can(org, 'ledger.write') then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  for t in select * from public.ledger_templates where organization_id = org and active and next_due <= current_date for update loop
    n := 0;
    while t.next_due <= current_date and n < 24 loop
      -- a due date in a closed year: the draft gets today's date
      d := case when app.ledger_year_closed(org, extract(year from t.next_due)::integer) then current_date else t.next_due end;
      with e as (
        insert into public.ledger_entries (organization_id, account_id, entry_date, direction, amount_cents, text)
        values (org, t.account_id, d, t.direction, t.amount_cents, t.text) returning id)
      insert into public.ledger_splits (organization_id, entry_id, category_id, action_id, group_id, amount_cents)
      select org, e.id, t.category_id, t.action_id, t.group_id, t.amount_cents from e;
      t.next_due := app.ledger_next_due(t.next_due, t.period, t.anchor_day);
      n := n + 1;
      made := made + 1;
    end loop;
    update public.ledger_templates set next_due = t.next_due where id = t.id;
  end loop;
  return made;
end $$;
revoke execute on function app.ledger_next_due(date, text, integer) from anon, public;
revoke execute on function public.generate_ledger_drafts(uuid) from anon, public;
grant execute on function public.generate_ledger_drafts(uuid) to authenticated;

-- the dashboard counts due templates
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
    'templates_due', (select count(*) from public.ledger_templates t where t.organization_id = org and t.active and t.next_due <= current_date));
end $$;
