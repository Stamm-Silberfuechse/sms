-- Hooks (issue #73): the administration sets who gets which notification (mail or push) when something happens in an area. First area:
-- Fundsachen. The trigger only announces the event with pg_notify('sms_notify', ...); sms-api (src/hooks.js) finds the matching hooks,
-- resolves the recipients and sends. New areas = a trigger like app.notify_fundsache() plus the area in the check constraint below.

create table public.hooks (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations on delete cascade,
  area text not null check (area in ('fundsachen')),
  event text not null check (event in ('created', 'updated', 'claimed', 'archived', 'deleted')),
  action text not null check (action in ('mail', 'push')),
  to_creator boolean not null default false,        -- the login that created the row (created_by)
  to_actor boolean not null default false,          -- the login that caused the event ("letzte Bearbeitung")
  to_roles text[] not null default '{}',            -- public.roles keys: all members of these roles
  note text not null default '',
  enabled boolean not null default true,
  created_at timestamptz not null default now(),
  created_by uuid default auth.uid(),
  updated_at timestamptz,
  updated_by uuid,
  unique (organization_id, id),
  check (to_creator or to_actor or cardinality(to_roles) > 0)
);
create index hooks_lookup on public.hooks (organization_id, area, event) where enabled;

alter table public.hooks enable row level security;
create policy admin on public.hooks for all to authenticated
  using (app.can(organization_id, 'org.admin')) with check (app.can(organization_id, 'org.admin'));
create trigger zz_activity after insert or update or delete on public.hooks for each row execute function app.log_activity();

-- what happened to a Fundsache: one of the events of the table above (old is null for an insert, new for a delete)
create function app.fundsache_hook_event(old_row public.fundsachen, new_row public.fundsachen) returns text
language sql immutable set search_path = '' as $$
  select case
    when old_row is null then 'created'
    when new_row is null then 'deleted'
    when new_row.claimed and not old_row.claimed then 'claimed'
    when new_row.archived and not old_row.archived then 'archived'
    else 'updated'
  end $$;
revoke execute on function app.fundsache_hook_event(public.fundsachen, public.fundsachen) from anon, authenticated, public;

create function app.notify_fundsache() returns trigger language plpgsql security definer set search_path = '' as $$
declare
  ev text;
  row_ public.fundsachen;
begin
  if current_setting('app.skip_activity', true) = 'on' then
    return coalesce(new, old);
  end if;
  row_ := coalesce(new, old);
  ev := app.fundsache_hook_event(case when tg_op = 'INSERT' then null else old end, case when tg_op = 'DELETE' then null else new end);
  -- keep the channel quiet when nobody listens for this event
  if exists (select 1 from public.hooks h
             where h.organization_id = row_.organization_id and h.area = 'fundsachen' and h.event = ev and h.enabled) then
    perform pg_notify('sms_notify', json_build_object(
      'type', 'hook', 'area', 'fundsachen', 'event', ev, 'org', row_.organization_id, 'id', row_.id, 'title', row_.title,
      'created_by', row_.created_by, 'by', auth.uid())::text);
  end if;
  return coalesce(new, old);
end $$;
create trigger notify after insert or update or delete on public.fundsachen for each row execute function app.notify_fundsache();

-- "Mein Konto": a switch for these notifications (the master switch 'push' still counts)
alter table public.account_preferences drop constraint account_preferences_key_check;
alter table public.account_preferences add constraint account_preferences_key_check
  check (key in ('push', 'feed', 'newsletter', 'hooks'));
