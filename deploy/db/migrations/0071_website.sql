-- Website-API (issue #275): the static website (repo homepage-hugo) fetches data while it is built, with an API token of the
-- organization. Rule: no personal data except names, and names only of persons who agreed in Mein Konto (person_website, #276),
-- in the form they chose. No photos of persons, no contact data, no birthdays, no addresses.
--
--   person_website  consent + name form per person (the person's own login, or the guardians / household logins of a child)
--   group_website   what the website says about a group (shown at all, text, meeting time, audience, founded, former, members)
--   calendars.on_website   events of such calendars appear on the website (title, time, calendar, groups only)
--   api_tokens      tokens for the website, stored as a SHA-256 hash; created and revoked by org.admin, checked by sms-api

create table public.person_website (
  organization_id uuid not null,
  person_id uuid primary key,
  consent boolean not null default false,
  name_format text not null default 'first' check (name_format in ('first', 'full', 'nickname', 'first_nickname')),
  updated_at timestamptz not null default now(),
  updated_by uuid default auth.uid(),
  foreign key (organization_id, person_id) references public.persons (organization_id, id) on delete cascade
);
alter table public.person_website enable row level security;
-- the person itself, its guardians and household logins decide; those who may read persons see it
create policy read on public.person_website for select to authenticated
  using (person_id in (select app.actable_person_ids()) or app.can(organization_id, 'persons.read'));
create policy own on public.person_website for insert to authenticated
  with check (person_id in (select app.actable_person_ids()));
create policy own_update on public.person_website for update to authenticated
  using (person_id in (select app.actable_person_ids())) with check (person_id in (select app.actable_person_ids()));
create policy own_delete on public.person_website for delete to authenticated
  using (person_id in (select app.actable_person_ids()));
create trigger zz_activity after insert or update or delete on public.person_website
  for each row execute function app.log_activity();

create table public.group_website (
  organization_id uuid not null,
  group_id uuid primary key,
  visible boolean not null default false,
  former boolean not null default false,               -- "Ehemalige Gruppen"
  show_members boolean not null default false,         -- list the members (with consent), e.g. Roverrunden
  description text not null default '' check (length(description) <= 4000),
  meeting text not null default '' check (length(meeting) <= 200),     -- "Montag, 17:00–18:30"
  audience text not null default '' check (length(audience) <= 200),   -- "Mädchen, 10–13 Jahre"
  founded text not null default '' check (length(founded) <= 100),     -- "Mai 2022"
  updated_at timestamptz,
  updated_by uuid,
  foreign key (organization_id, group_id) references public.groups (organization_id, id) on delete cascade
);
create trigger touch before update on public.group_website for each row execute function app.touch();
create trigger zz_activity after insert or update or delete on public.group_website
  for each row execute function app.log_activity();
alter table public.group_website enable row level security;
create policy read on public.group_website for select to authenticated using (app.is_member(organization_id));
create policy write on public.group_website for all to authenticated
  using (app.can(organization_id, 'groups.write')) with check (app.can(organization_id, 'groups.write'));

alter table public.calendars add column on_website boolean not null default false;

create table public.api_tokens (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations on delete cascade,
  name text not null check (length(trim(name)) between 1 and 100),
  token_hash text not null unique,
  hint text not null,                                  -- the last characters, to recognize it
  created_at timestamptz not null default now(),
  created_by uuid default auth.uid(),
  last_used_at timestamptz,
  revoked_at timestamptz
);
alter table public.api_tokens enable row level security;
create policy read on public.api_tokens for select to authenticated using (app.can(organization_id, 'org.admin'));
-- written only through create_api_token() / revoke_api_token() and by sms-api (last_used_at)

/** a new token; the clear text is returned once and never stored */
create function public.create_api_token(org uuid, token_name text) returns text language plpgsql security definer set search_path = '' as $$
declare
  token text := 'smsw_' || encode(extensions.gen_random_bytes(32), 'hex');
begin
  if not app.can(org, 'org.admin') then
    raise exception 'Dafür fehlt dir die Berechtigung.' using errcode = '42501';
  end if;
  insert into public.api_tokens (organization_id, name, token_hash, hint)
  values (org, trim(token_name), encode(extensions.digest(token, 'sha256'), 'hex'), right(token, 4));
  perform app.log_event(org, auth.uid(), 'api_token.create', 'website', trim(token_name));
  return token;
end $$;

create function public.revoke_api_token(token_id uuid) returns void language plpgsql security definer set search_path = '' as $$
declare
  t public.api_tokens;
begin
  select * into t from public.api_tokens where id = token_id;
  if t.id is null or not app.can(t.organization_id, 'org.admin') then
    raise exception 'Dafür fehlt dir die Berechtigung.' using errcode = '42501';
  end if;
  update public.api_tokens set revoked_at = coalesce(revoked_at, now()) where id = token_id;
  perform app.log_event(t.organization_id, auth.uid(), 'api_token.revoke', 'website', t.name);
end $$;
revoke execute on function public.create_api_token(uuid, text), public.revoke_api_token(uuid) from anon, public;
grant execute on function public.create_api_token(uuid, text), public.revoke_api_token(uuid) to authenticated;

/** the name as the person chose to show it */
create function app.website_name(p public.persons, fmt text) returns text language sql immutable set search_path = '' as $$
  select case fmt
    when 'full' then p.first_name || ' ' || p.last_name
    when 'nickname' then coalesce(nullif(trim(p.nickname), ''), p.first_name)
    when 'first_nickname' then case when coalesce(trim(p.nickname), '') <> '' then p.first_name || ' (' || trim(p.nickname) || ')' else p.first_name end
    else p.first_name
  end $$;

/** names (with consent) of the given persons, sorted; nothing else about them */
create function app.website_names(org uuid, ids uuid[]) returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(n order by n), '[]'::jsonb) from (
    select distinct app.website_name(p, w.name_format) as n
    from public.persons p join public.person_website w on w.person_id = p.id and w.consent
    where p.organization_id = org and p.id = any (ids)) names $$;

/** everything the website shows of an organization except the events (sms-api, after checking the token) */
create function app.website_data(org uuid) returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'organization', (select jsonb_build_object('name', o.name, 'short_name', o.short_name) from public.organizations o where o.id = org),
    'kinds', coalesce((select jsonb_agg(jsonb_build_object('key', k.key, 'name', k.name) order by k.sort, k.name)
      from public.group_kinds k where k.organization_id = org), '[]'::jsonb),
    'groups', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', g.id, 'parent_id', g.parent_id, 'name', g.name, 'kind', g.kind, 'sort', g.sort,
        'former', w.former, 'description', w.description, 'meeting', w.meeting, 'audience', w.audience, 'founded', w.founded,
        'leaders', app.website_names(org, array(
          select m.person_id from public.group_memberships m join public.persons p on p.id = m.person_id
          where m.group_id = g.id and m.function = 'leader' and p.status <> 'former')),
        'members', case when w.show_members then app.website_names(org, array(
          select m.person_id from public.group_memberships m where m.group_id = g.id and m.function = 'member')) else '[]'::jsonb end)
        order by g.sort, g.name)
      from public.groups g join public.group_website w on w.group_id = g.id and w.visible
      where g.organization_id = org), '[]'::jsonb),
    -- offices of the chart; offices of groups that are not on the website are left out
    'positions', coalesce((
      select jsonb_agg(jsonb_build_object('title', t.title, 'group_id', t.group_id, 'names', t.names) order by t.sort)
      from (
        select o.title, o.group_id, min(o.sort) as sort, app.website_names(org, array_agg(o.person_id)) as names
        from public.org_positions o
        where o.organization_id = org
          and (o.group_id is null or exists (select 1 from public.group_website w where w.group_id = o.group_id and w.visible))
        group by o.title, o.group_id) t), '[]'::jsonb)) $$;

/** events of the calendars shown on the website, from .. to: only title, time, calendar and groups */
create function app.website_events(org uuid, from_ts timestamptz, to_ts timestamptz) returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', e.id, 'title', e.title, 'starts_at', e.starts_at, 'ends_at', e.ends_at, 'all_day', e.all_day,
    'end_time_unspecified', e.end_time_unspecified, 'calendar', c.key,
    'groups', coalesce((select jsonb_agg(g.name order by g.sort, g.name) from public.event_groups eg
      join public.groups g on g.id = eg.group_id where eg.event_id = e.id), '[]'::jsonb))
    order by e.starts_at, e.title), '[]'::jsonb)
  from public.events e join public.calendars c on c.id = e.calendar_id and c.on_website
  where e.organization_id = org and e.show_in_calendar
    and coalesce(e.ends_at, e.starts_at) >= from_ts and e.starts_at < to_ts $$;

/** the calendars shown on the website (name and key) */
create function app.website_calendars(org uuid) returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('key', c.key, 'name', c.name, 'color', c.color) order by c.sort, c.name), '[]'::jsonb)
  from public.calendars c where c.organization_id = org and c.on_website $$;

revoke execute on function app.website_name(public.persons, text), app.website_names(uuid, uuid[]), app.website_data(uuid),
  app.website_events(uuid, timestamptz, timestamptz), app.website_calendars(uuid) from anon, authenticated, public;
grant execute on function app.website_data(uuid), app.website_events(uuid, timestamptz, timestamptz), app.website_calendars(uuid),
  app.website_names(uuid, uuid[]), app.website_name(public.persons, text) to service_role;
