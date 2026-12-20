-- Web Push: subscriptions per login and device; sms-api sends (VAPID). Events that should notify
-- someone are announced with pg_notify('sms_notify', json) and picked up by sms-api.

create table public.push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null default auth.uid() references public.accounts on delete cascade,
  endpoint text not null unique,
  p256dh text not null,
  auth text not null,
  user_agent text not null default '',
  created_at timestamptz not null default now(),
  last_used_at timestamptz
);
create index push_subscriptions_account on public.push_subscriptions (account_id);

alter table public.push_subscriptions enable row level security;
create policy own on public.push_subscriptions for all to authenticated
  using (account_id = auth.uid()) with check (account_id = auth.uid());

-- a newsletter waits for approval: tell the approvers
create function app.notify_mail_pending() returns trigger language plpgsql as $$
begin
  if new.status = 'pending' and old.status is distinct from 'pending' then
    perform pg_notify('sms_notify', json_build_object(
      'type', 'mail_pending', 'mail_id', new.id, 'organization_id', new.organization_id, 'by', auth.uid())::text);
  end if;
  return new;
end $$;
create trigger notify_pending after update of status on public.mails
  for each row execute function app.notify_mail_pending();
