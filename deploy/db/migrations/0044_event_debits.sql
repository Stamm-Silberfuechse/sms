-- Direct debit for an event (issue #77): after the registration is closed the treasurer debits the participation fee of the registered
-- members. An "event debit" ties the SEPA run to the event and keeps who was debited (ids and amounts only). Written by sms-api.

alter table public.sepa_runs add column event_id uuid;
alter table public.sepa_runs
  add foreign key (organization_id, event_id) references public.events (organization_id, id) on delete set null (event_id);

create table public.event_debits (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  event_id uuid not null,
  sepa_run_id uuid,
  collection_date date not null,
  reference text not null,
  person_ids uuid[] not null,
  amounts numeric(10, 2)[] not null,        -- same order as person_ids
  total numeric(10, 2) not null,
  created_at timestamptz not null default now(),
  created_by uuid default auth.uid(),
  unique (organization_id, id),
  foreign key (organization_id, event_id) references public.events (organization_id, id) on delete restrict,
  foreign key (organization_id, sepa_run_id) references public.sepa_runs (organization_id, id) on delete cascade
);
create index event_debits_event on public.event_debits (event_id);
alter table public.event_debits enable row level security;
-- no write policies: sms-api writes after checking fees.write and bank.read
create policy read on public.event_debits for select to authenticated using (app.can(organization_id, 'fees.read'));
create trigger zz_activity after insert or update or delete on public.event_debits for each row execute function app.log_activity();
