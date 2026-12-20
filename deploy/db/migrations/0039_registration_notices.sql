-- New self-registrations: sms-api looks at the Authentik group "Pending Approval" every few minutes and sends each new login to those who may
-- approve it as a push notification (issue #22). This table remembers which logins were announced already. Only sms-api uses it.
create table public.registration_notices (
  account_id uuid primary key,
  created_at timestamptz not null default now()
);
alter table public.registration_notices enable row level security;
-- no policies: sms-api (service role) only
