-- Recurring events. A series keeps its rule; its dates are ordinary events with series_id, so
-- everything that works with events (calendar, groups, lost and found, galleries) works with every
-- date, and single dates can still be changed or cancelled on their own.
--   rule: {"freq": "weekly" | "biweekly" | "monthly" | "monthly_weekday", "until": "yyyy-mm-dd" | null, "count": n | null}

create table public.event_series (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations on delete cascade,
  rule jsonb not null check (rule ->> 'freq' in ('weekly', 'biweekly', 'monthly', 'monthly_weekday')),
  created_at timestamptz not null default now(),
  created_by uuid default auth.uid(),
  unique (organization_id, id)
);

alter table public.events add column series_id uuid;
alter table public.events add foreign key (organization_id, series_id)
  references public.event_series (organization_id, id) on delete set null (series_id);
create index events_series on public.events (series_id) where series_id is not null;

alter table public.event_series enable row level security;
create policy read on public.event_series for select to authenticated using (app.is_member(organization_id));
create policy write on public.event_series for all to authenticated
  using (app.can(organization_id, 'events.write')) with check (app.can(organization_id, 'events.write'));
