-- Benachrichtigungszentrale (issue #273): jede Benachrichtigung, die sms-api an einen Login schickt, wird hier zuerst gespeichert und
-- geht dann (je nach den Push-Einstellungen in Mein Konto) als Web Push an dessen Geräte. Die Glocke in der Kopfleiste und die Seite
-- /notifications zeigen sie. Geschrieben wird nur von sms-api (service_role); ein Login liest, markiert als gelesen und löscht nur die
-- eigenen. Spalten, die ein Login ändern darf: nur read_at (grants.sql).

create table public.notifications (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references public.accounts on delete cascade,
  topic text not null default '' check (length(topic) <= 40),     -- what it is about (icon in the app): ticket, announcement, mail, feed, …
  title text not null check (length(title) between 1 and 200),
  body text not null default '' check (length(body) <= 1000),
  url text not null default '' check (length(url) <= 1000 and (url = '' or url like '/%')),  -- a page of this app
  created_at timestamptz not null default now(),
  read_at timestamptz
);
create index notifications_account on public.notifications (account_id, created_at desc);
create index notifications_unread on public.notifications (account_id) where read_at is null;

alter table public.notifications enable row level security;
create policy own_read on public.notifications for select to authenticated using (account_id = auth.uid());
create policy own_update on public.notifications for update to authenticated
  using (account_id = auth.uid()) with check (account_id = auth.uid());
create policy own_delete on public.notifications for delete to authenticated using (account_id = auth.uid());

-- new ones appear at the bell without reloading (Realtime applies the read policy)
alter publication supabase_realtime add table public.notifications;
