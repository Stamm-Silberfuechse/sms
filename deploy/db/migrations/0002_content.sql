-- Content of an organization: events, newsletters, lost and found; file storage; live updates.

create type public.mail_status as enum ('draft', 'pending', 'approved', 'rejected', 'sending', 'sent', 'failed');

-- ---------------------------------------------------------------------------------------------
-- Events
-- ---------------------------------------------------------------------------------------------
create table public.events (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations on delete cascade,
  calendar_id uuid,
  title text not null,
  description text not null default '',  -- may contain HTML
  location text not null default '',
  starts_at timestamptz not null,
  ends_at timestamptz,
  all_day boolean not null default false,
  end_time_unspecified boolean not null default false,
  show_in_calendar boolean not null default true,
  google_event_id text,                  -- set by the calendar sync
  attachments jsonb not null default '[]'::jsonb,  -- storage paths in bucket "events"
  created_at timestamptz not null default now(),
  created_by uuid default auth.uid(),
  updated_at timestamptz,
  updated_by uuid,
  unique (organization_id, id),
  check (ends_at is null or ends_at >= starts_at),
  foreign key (organization_id, calendar_id) references public.calendars (organization_id, id) on delete set null (calendar_id)
);
create index events_org_start on public.events (organization_id, starts_at);

create table public.event_groups (
  organization_id uuid not null,
  event_id uuid not null,
  group_id uuid not null,
  primary key (event_id, group_id),
  foreign key (organization_id, event_id) references public.events (organization_id, id) on delete cascade,
  foreign key (organization_id, group_id) references public.groups (organization_id, id) on delete cascade
);

-- ---------------------------------------------------------------------------------------------
-- Newsletters (sent by the backend, recipients always in BCC)
-- ---------------------------------------------------------------------------------------------
create table public.mails (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations on delete cascade,
  sender text not null,                  -- key of organizations.settings.mail_senders
  subject text not null default '',
  body_html text not null default '',
  body_plain text not null default '',
  body_mjml text not null default '',
  status public.mail_status not null default 'draft',
  include_guardians boolean not null default true,  -- children's mails also go to their guardians
  extra_recipients text[] not null default '{}',
  attachments jsonb not null default '[]'::jsonb,   -- storage paths in bucket "mail-attachments"
  archived boolean not null default false,
  approved_by uuid,
  approved_at timestamptz,
  sent_at timestamptz,
  error text,
  created_at timestamptz not null default now(),
  created_by uuid default auth.uid(),
  updated_at timestamptz,
  updated_by uuid,
  unique (organization_id, id)
);

create table public.mail_recipient_groups (
  organization_id uuid not null,
  mail_id uuid not null,
  group_id uuid not null,
  primary key (mail_id, group_id),
  foreign key (organization_id, mail_id) references public.mails (organization_id, id) on delete cascade,
  foreign key (organization_id, group_id) references public.groups (organization_id, id) on delete cascade
);

-- writers draft and submit; approvers approve/reject; only the backend marks sending/sent/failed
create function app.guard_mail_status() returns trigger language plpgsql as $$
begin
  if coalesce(auth.role(), '') in ('', 'service_role') or new.status = old.status then
    return new;
  end if;
  if new.status in ('approved', 'rejected') then
    if not app.can(new.organization_id, 'mails.approve') then
      raise exception 'Nur wer Mails freigeben darf, kann sie freigeben oder ablehnen' using errcode = '42501';
    end if;
    new.approved_by := auth.uid();
    new.approved_at := now();
  elsif new.status in ('sending', 'sent', 'failed') or old.status in ('approved', 'sending', 'sent') then
    raise exception 'Versendete oder freigegebene Mails ändert nur der Versand' using errcode = '42501';
  end if;
  return new;
end $$;
create trigger guard_status before update on public.mails for each row execute function app.guard_mail_status();

-- ---------------------------------------------------------------------------------------------
-- Lost and found
-- ---------------------------------------------------------------------------------------------
create table public.fundsachen (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations on delete cascade,
  title text not null,
  description text not null default '',
  location text not null default '',
  found_on date not null default current_date,
  claimed boolean not null default false,
  archived boolean not null default false,
  media jsonb not null default '[]'::jsonb,  -- [{"path": "...", "mime_type": "...", "thumbnail_path": "..."}] in bucket "fundsachen"
  created_at timestamptz not null default now(),
  created_by uuid default auth.uid(),
  updated_at timestamptz,
  updated_by uuid,
  unique (organization_id, id)
);
create index fundsachen_org_found on public.fundsachen (organization_id, found_on desc);

create table public.fundsache_events (
  organization_id uuid not null,
  fundsache_id uuid not null,
  event_id uuid not null,
  primary key (fundsache_id, event_id),
  foreign key (organization_id, fundsache_id) references public.fundsachen (organization_id, id) on delete cascade,
  foreign key (organization_id, event_id) references public.events (organization_id, id) on delete cascade
);

create trigger touch before update on public.events for each row execute function app.touch();
create trigger touch before update on public.mails for each row execute function app.touch();
create trigger touch before update on public.fundsachen for each row execute function app.touch();

-- ---------------------------------------------------------------------------------------------
-- Row-level security
-- ---------------------------------------------------------------------------------------------
alter table public.events enable row level security;
alter table public.event_groups enable row level security;
alter table public.mails enable row level security;
alter table public.mail_recipient_groups enable row level security;
alter table public.fundsachen enable row level security;
alter table public.fundsache_events enable row level security;

create policy read on public.events for select to authenticated using (app.is_member(organization_id));
create policy write on public.events for all to authenticated
  using (app.can(organization_id, 'events.write')) with check (app.can(organization_id, 'events.write'));
create policy read on public.event_groups for select to authenticated using (app.is_member(organization_id));
create policy write on public.event_groups for all to authenticated
  using (app.can(organization_id, 'events.write')) with check (app.can(organization_id, 'events.write'));

create policy read on public.mails for select to authenticated
  using (app.can(organization_id, 'mails.write') or app.can(organization_id, 'mails.approve'));
create policy add on public.mails for insert to authenticated
  with check (app.can(organization_id, 'mails.write') and status in ('draft', 'pending'));
create policy edit on public.mails for update to authenticated
  using (app.can(organization_id, 'mails.write') or app.can(organization_id, 'mails.approve'))
  with check (app.can(organization_id, 'mails.write') or app.can(organization_id, 'mails.approve'));
create policy remove on public.mails for delete to authenticated
  using (app.can(organization_id, 'mails.write') and status in ('draft', 'pending', 'rejected'));
create policy read on public.mail_recipient_groups for select to authenticated
  using (app.can(organization_id, 'mails.write') or app.can(organization_id, 'mails.approve'));
create policy write on public.mail_recipient_groups for all to authenticated
  using (app.can(organization_id, 'mails.write') and exists (select 1 from public.mails m
         where m.id = mail_id and m.status in ('draft', 'pending', 'rejected')))
  with check (app.can(organization_id, 'mails.write') and exists (select 1 from public.mails m
         where m.id = mail_id and m.status in ('draft', 'pending', 'rejected')));

create policy read on public.fundsachen for select to authenticated using (app.is_member(organization_id));
create policy write on public.fundsachen for all to authenticated
  using (app.can(organization_id, 'fundsachen.write')) with check (app.can(organization_id, 'fundsachen.write'));
create policy read on public.fundsache_events for select to authenticated using (app.is_member(organization_id));
create policy write on public.fundsache_events for all to authenticated
  using (app.can(organization_id, 'fundsachen.write')) with check (app.can(organization_id, 'fundsachen.write'));

-- ---------------------------------------------------------------------------------------------
-- Storage: one private bucket per kind of file; the first folder is always the organization id
--   avatars/<org>/<person>/<file>      persons who may see / act for that person
--   events/<org>/<event>/<file>        members read, events.write writes
--   fundsachen/<org>/<item>/<file>     members read, fundsachen.write writes
--   mail-attachments/<org>/<mail>/<file>  newsletter writers and approvers
-- ---------------------------------------------------------------------------------------------
insert into storage.buckets (id, name, public) values
  ('avatars', 'avatars', false), ('events', 'events', false),
  ('fundsachen', 'fundsachen', false), ('mail-attachments', 'mail-attachments', false)
on conflict (id) do nothing;

-- n-th folder of an object path as uuid, null if it isn't one
create function app.path_uuid(path text, n integer) returns uuid language sql immutable as $$
  select case when split_part(path, '/', n) ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
              then split_part(path, '/', n)::uuid end $$;

create function app.can_read_object(bucket text, path text) returns boolean language sql stable security definer set search_path = '' as $$
  select case bucket
    when 'avatars' then app.can_read_person(app.path_uuid(path, 1), app.path_uuid(path, 2))
    when 'events' then app.is_member(app.path_uuid(path, 1))
    when 'fundsachen' then app.is_member(app.path_uuid(path, 1))
    when 'mail-attachments' then app.can(app.path_uuid(path, 1), 'mails.write') or app.can(app.path_uuid(path, 1), 'mails.approve')
    else false end
  and app.path_uuid(path, 1) is not null $$;

create function app.can_write_object(bucket text, path text) returns boolean language sql stable security definer set search_path = '' as $$
  select case bucket
    when 'avatars' then app.can(app.path_uuid(path, 1), 'persons.write')
      or (app.can_act_for(app.path_uuid(path, 2))
          and exists (select 1 from public.persons p where p.id = app.path_uuid(path, 2) and p.organization_id = app.path_uuid(path, 1)))
    when 'events' then app.can(app.path_uuid(path, 1), 'events.write')
    when 'fundsachen' then app.can(app.path_uuid(path, 1), 'fundsachen.write')
    when 'mail-attachments' then app.can(app.path_uuid(path, 1), 'mails.write')
    else false end
  and app.path_uuid(path, 1) is not null $$;

grant execute on function app.path_uuid(text, integer), app.can_read_object(text, text), app.can_write_object(text, text)
  to anon, authenticated, service_role;

create policy sms_read on storage.objects for select to authenticated using (app.can_read_object(bucket_id, name));
create policy sms_insert on storage.objects for insert to authenticated with check (app.can_write_object(bucket_id, name));
create policy sms_update on storage.objects for update to authenticated
  using (app.can_write_object(bucket_id, name)) with check (app.can_write_object(bucket_id, name));
create policy sms_delete on storage.objects for delete to authenticated using (app.can_write_object(bucket_id, name));

-- ---------------------------------------------------------------------------------------------
-- Live updates (Realtime applies the same RLS per subscriber)
-- ---------------------------------------------------------------------------------------------
do $$ begin
  if not exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    create publication supabase_realtime;
  end if;
end $$;
alter publication supabase_realtime add table public.groups, public.group_memberships, public.events,
  public.mails, public.fundsachen, public.persons;
