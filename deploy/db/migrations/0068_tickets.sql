-- Feedback-Tickets (issue #268): jeder Zugang meldet über den Button unten rechts einen Wunsch, Fehler oder eine Änderung; die Entwickler-Rolle
-- (tickets.read / tickets.write) liest und bearbeitet sie unter Verwaltung → Tickets. Gelesen wird sonst nur das eigene Ticket.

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
    'tickets.read', 'tickets.write'
  ]::text[] $$;

create table public.tickets (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations on delete cascade,
  kind text not null check (kind in ('wunsch', 'fehler', 'aenderung')),
  message text not null check (length(btrim(message)) between 1 and 4000),
  page_url text not null default '' check (length(page_url) <= 1000),     -- the page the ticket was written on
  app_version text not null default '' check (length(app_version) <= 100),
  user_agent text not null default '' check (length(user_agent) <= 400),
  status text not null default 'offen' check (status in ('offen', 'in_arbeit', 'erledigt', 'abgelehnt')),
  note text not null default '' check (length(note) <= 4000),             -- the developer's note
  reporter_name text not null default '',                                 -- set by the database from the login
  created_at timestamptz not null default now(),
  created_by uuid not null default auth.uid(),
  updated_at timestamptz,
  updated_by uuid
);
create index tickets_org on public.tickets (organization_id, created_at desc);

create function app.ticket_reporter() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  new.reporter_name := coalesce((select coalesce(nullif(btrim(a.name), ''), a.email) from public.accounts a where a.id = new.created_by), '');
  return new;
end $$;
create trigger reporter before insert on public.tickets for each row execute function app.ticket_reporter();
create trigger touch before update on public.tickets for each row execute function app.touch();
create trigger zz_activity after insert or update or delete on public.tickets for each row execute function app.log_activity();

alter table public.tickets enable row level security;
create policy read on public.tickets for select to authenticated using (app.can(organization_id, 'tickets.read') or created_by = auth.uid());
create policy create_own on public.tickets for insert to authenticated with check (app.is_member(organization_id) and created_by = auth.uid());
create policy handle on public.tickets for update to authenticated using (app.can(organization_id, 'tickets.write')) with check (app.can(organization_id, 'tickets.write'));
create policy remove on public.tickets for delete to authenticated using (app.can(organization_id, 'tickets.write'));
