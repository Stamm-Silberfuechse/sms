-- Announcements on the start page (issue #74): title, rich text and own link buttons, for chosen groups (none = everybody), visible
-- between two dates. Written by roles with announcements.write; read by the audience, with the same rule as events with groups (0042):
-- members of the groups and their subgroups, their families, the leaders.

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
    'announcements.write'
  ]::text[] $$;

create table public.announcements (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations on delete cascade,
  title text not null check (length(title) between 1 and 200),
  body_html text not null default '',                 -- rich text of the editor; the app sanitizes it when it renders it
  links jsonb not null default '[]' check (jsonb_typeof(links) = 'array'),   -- [{"label": "Zur Anmeldung", "url": "/anmeldung/..."}]
  event_id uuid,                                       -- the event this announces (optional)
  visible_from timestamptz not null default now(),
  visible_until timestamptz,                           -- null = no end
  created_at timestamptz not null default now(),
  created_by uuid default auth.uid(),
  updated_at timestamptz,
  updated_by uuid,
  unique (organization_id, id),
  foreign key (organization_id, event_id) references public.events (organization_id, id) on delete set null (event_id)
);
create index announcements_org on public.announcements (organization_id, visible_from desc);

create table public.announcement_groups (
  organization_id uuid not null,
  announcement_id uuid not null,
  group_id uuid not null,
  primary key (announcement_id, group_id),
  foreign key (organization_id, announcement_id) references public.announcements (organization_id, id) on delete cascade,
  foreign key (organization_id, group_id) references public.groups (organization_id, id) on delete cascade
);

-- links: at most 5, a label of 1-60 characters, an address that is http(s) or an internal path (never javascript:, never //host)
create function app.check_announcement_links() returns trigger language plpgsql set search_path = '' as $$
declare
  l jsonb;
begin
  if jsonb_array_length(new.links) > 5 then
    raise exception 'Höchstens 5 Links.' using errcode = '23514';
  end if;
  for l in select * from jsonb_array_elements(new.links) loop
    if jsonb_typeof(l) <> 'object' or jsonb_typeof(l -> 'label') is distinct from 'string' or jsonb_typeof(l -> 'url') is distinct from 'string'
       or length(l ->> 'label') not between 1 and 60
       or not (l ->> 'url' ~* '^(https?://[^\s]+|/[^/\s][^\s]*|/)$') then
      raise exception 'Ungültiger Link: Beschriftung 1-60 Zeichen, Adresse mit http(s):// oder ein Pfad wie /termine/…' using errcode = '23514';
    end if;
  end loop;
  return new;
end $$;
create trigger links before insert or update on public.announcements for each row execute function app.check_announcement_links();
create trigger touch before update on public.announcements for each row execute function app.touch();

-- who sees an announcement: writers all of them; others the current ones of their audience
create function app.announcement_visible(a public.announcements, audience uuid[]) returns boolean language sql stable security definer set search_path = '' as $$
  select app.is_member(a.organization_id) and (
    app.can(a.organization_id, 'announcements.write')
    or (a.visible_from <= now() and (a.visible_until is null or a.visible_until > now())
        and (not exists (select 1 from public.announcement_groups g where g.announcement_id = a.id)
             or exists (select 1 from public.announcement_groups g where g.announcement_id = a.id and g.group_id = any (audience))))) $$;
grant execute on function app.announcement_visible(public.announcements, uuid[]) to authenticated, service_role;

alter table public.announcements enable row level security;
alter table public.announcement_groups enable row level security;
create policy read on public.announcements for select to authenticated
  using (app.announcement_visible(announcements, (select app.my_audience_groups())));
create policy write on public.announcements for all to authenticated
  using (app.can(organization_id, 'announcements.write')) with check (app.can(organization_id, 'announcements.write'));
create policy read on public.announcement_groups for select to authenticated
  using (exists (select 1 from public.announcements a where a.id = announcement_id));
create policy write on public.announcement_groups for all to authenticated
  using (app.can(organization_id, 'announcements.write')) with check (app.can(organization_id, 'announcements.write'));

create trigger zz_activity after insert or update or delete on public.announcements for each row execute function app.log_activity();
create trigger zz_activity after insert or update or delete on public.announcement_groups for each row execute function app.log_activity();
