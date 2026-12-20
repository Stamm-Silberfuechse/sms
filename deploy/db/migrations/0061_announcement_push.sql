-- Push for announcements (issue #224): when an announcement went out as a push notification (null = not sent). sms-api sets it, so
-- an announcement is announced at most once.
alter table public.announcements add column pushed_at timestamptz;
