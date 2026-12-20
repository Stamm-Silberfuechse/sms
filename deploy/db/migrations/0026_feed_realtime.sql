-- New feed posts reach open feed pages at once (row-level security still decides who gets which row).
alter publication supabase_realtime add table public.event_posts;
