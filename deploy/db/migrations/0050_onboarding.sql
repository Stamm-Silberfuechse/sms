-- Einführung (issue #121): what a login has done of the guided tour and the "Los geht's" checklist, kept per login and
-- organization in the database (not in the browser), so it follows the person to every device.
--   key 'tour'        the guided tour: done or skipped; no row = not offered yet
--   key 'checklist'   the checklist on the start page: skipped = hidden by the person
--   key 'task:<id>'   one task of the checklist: done (ticked) or skipped
-- "Einführung wiederholen" deletes the person's rows.
create table public.onboarding (
  account_id uuid not null,
  organization_id uuid not null references public.organizations on delete cascade,
  key text not null check (key ~ '^[a-z0-9_.:-]{1,60}$'),
  status text not null check (status in ('done', 'skipped')),
  updated_at timestamptz not null default now(),
  primary key (account_id, organization_id, key)
);
alter table public.onboarding enable row level security;
create policy own on public.onboarding for all to authenticated
  using (account_id = auth.uid() and app.is_member(organization_id))
  with check (account_id = auth.uid() and app.is_member(organization_id));
