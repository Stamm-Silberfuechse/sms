-- Live feed for events: short posts with photos during long trips, read by the participants and their families
-- (not by all members), liked but not commented. Written by feed.write (Administration, Stammesführung,
-- Führungsrunde). Off by default per event; the families are subscribed to push notifications automatically.

create or replace function app.permission_keys() returns text[] language sql immutable as $$
  select array[
    'all', 'org.admin',
    'persons.read', 'persons.write',
    'health.read', 'health.write',
    'bank.read', 'bank.write',
    'groups.read', 'groups.write',
    'events.write',
    'registrations.read', 'registrations.write',
    'awards.read', 'awards.write',
    'faces.read', 'faces.write',
    'mails.read', 'mails.write', 'mails.approve',
    'galleries.write',
    'fundsachen.write',
    'feed.write'
  ]::text[] $$;

alter table public.events add column feed_enabled boolean not null default false;

create table public.event_posts (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  event_id uuid not null,
  author_account uuid not null default auth.uid(),
  author_person_id uuid,
  body text not null default '' check (length(body) <= 4000),
  pinned boolean not null default false,
  like_count integer not null default 0,   -- kept by a trigger; who liked stays private
  created_at timestamptz not null default now(),
  updated_at timestamptz,                  -- set by the app when the text changes (not by like counting)
  updated_by uuid,
  unique (organization_id, id),
  foreign key (organization_id, event_id) references public.events (organization_id, id) on delete cascade,
  foreign key (organization_id, author_person_id) references public.persons (organization_id, id) on delete set null (author_person_id)
);
create index event_posts_event on public.event_posts (event_id, created_at desc);

-- the photos of a post are gallery photos of the event (so tagging, consent and publishing apply). Gallery photos
-- are readable by all members: the photos of a feed post show in the event's gallery, the feed text does not.
alter table public.gallery_photos add column post_id uuid,
  add foreign key (organization_id, post_id) references public.event_posts (organization_id, id) on delete set null (post_id);
create index gallery_photos_post on public.gallery_photos (post_id) where post_id is not null;

create table public.post_likes (
  organization_id uuid not null,
  post_id uuid not null,
  account_id uuid not null default auth.uid() references public.accounts on delete cascade,
  created_at timestamptz not null default now(),
  primary key (post_id, account_id),
  foreign key (organization_id, post_id) references public.event_posts (organization_id, id) on delete cascade
);

create table public.feed_subscriptions (
  organization_id uuid not null,
  event_id uuid not null,
  account_id uuid not null default auth.uid() references public.accounts on delete cascade,
  created_at timestamptz not null default now(),
  primary key (event_id, account_id),
  foreign key (organization_id, event_id) references public.events (organization_id, id) on delete cascade
);

alter table public.event_posts enable row level security;
alter table public.post_likes enable row level security;
alter table public.feed_subscriptions enable row level security;

-- ---------------------------------------------------------------------------------------------
-- Audience
-- ---------------------------------------------------------------------------------------------
create function app.feed_open(event uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.events where id = event and feed_enabled) $$;

create function app.group_subtree(root uuid) returns setof uuid language sql stable security definer set search_path = '' as $$
  with recursive below as (
    select id from public.groups where id = root
    union select g.id from public.groups g join below b on g.parent_id = b.id)
  select id from below $$;

-- participants (registered, or member of one of the event's groups or their subgroups) and their guardians:
-- the login is such a person or may act for one
create function app.in_feed_audience(event uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.event_registrations r
    where r.event_id = event and r.status = 'registered' and r.person_id is not null and app.can_act_for(r.person_id))
  or exists (
    select 1 from public.event_groups eg
    join public.group_memberships m on m.group_id in (select app.group_subtree(eg.group_id))
    where eg.event_id = event and app.can_act_for(m.person_id)) $$;
grant execute on function app.feed_open(uuid), app.group_subtree(uuid), app.in_feed_audience(uuid) to authenticated, service_role;

-- the events whose feed this login may read: nobody outside the audience even learns that a feed exists
create function public.my_feeds() returns table (event_id uuid, title text, starts_at timestamptz, ends_at timestamptz, all_day boolean)
language sql stable security invoker set search_path = '' as $$
  select e.id, e.title, e.starts_at, e.ends_at, e.all_day from public.events e
  where e.feed_enabled and (app.in_feed_audience(e.id) or app.can(e.organization_id, 'feed.write')) $$;
grant execute on function public.my_feeds() to authenticated;

-- ---------------------------------------------------------------------------------------------
-- Access
-- ---------------------------------------------------------------------------------------------
create policy read on public.event_posts for select to authenticated
  using (app.can(organization_id, 'feed.write') or (app.feed_open(event_id) and app.in_feed_audience(event_id)));
create policy add on public.event_posts for insert to authenticated
  with check (app.can(organization_id, 'feed.write') and app.feed_open(event_id) and author_account = auth.uid());
create policy edit on public.event_posts for update to authenticated
  using (app.can(organization_id, 'feed.write')) with check (app.can(organization_id, 'feed.write'));
create policy remove on public.event_posts for delete to authenticated using (app.can(organization_id, 'feed.write'));

create policy read on public.post_likes for select to authenticated using (account_id = auth.uid());
create policy add on public.post_likes for insert to authenticated
  with check (account_id = auth.uid()
              and exists (select 1 from public.event_posts p where p.id = post_id and app.feed_open(p.event_id)
                          and (app.in_feed_audience(p.event_id) or app.can(p.organization_id, 'feed.write'))));
create policy remove on public.post_likes for delete to authenticated using (account_id = auth.uid());

create policy own on public.feed_subscriptions for all to authenticated
  using (account_id = auth.uid())
  with check (account_id = auth.uid() and (app.in_feed_audience(event_id) or app.can(organization_id, 'feed.write')));

-- the author is never faked: the name shown belongs to the login's own person
create function app.guard_post_author() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.author_person_id is not null and not exists (
       select 1 from public.persons p where p.id = new.author_person_id and p.account_id = auth.uid()) then
    new.author_person_id := null;
  end if;
  return new;
end $$;
create trigger guard_author before insert on public.event_posts for each row execute function app.guard_post_author();

-- ---------------------------------------------------------------------------------------------
-- Likes: the count is kept here, the likers stay private (writers see names)
-- ---------------------------------------------------------------------------------------------
create function app.count_likes() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    update public.event_posts set like_count = like_count + 1 where id = new.post_id;
  else
    update public.event_posts set like_count = greatest(like_count - 1, 0) where id = old.post_id;
  end if;
  return null;
end $$;
create trigger count after insert or delete on public.post_likes for each row execute function app.count_likes();

create function public.post_likers(post uuid) returns table (name text)
language sql stable security definer set search_path = '' as $$
  select coalesce(p.first_name || ' ' || left(p.last_name, 1) || '.', nullif(a.name, ''), nullif(a.email, ''), '–')
  from public.post_likes l
  join public.event_posts ep on ep.id = l.post_id
  left join public.accounts a on a.id = l.account_id
  left join lateral (select pe.first_name, pe.last_name from public.persons pe
                     where pe.account_id = l.account_id and pe.organization_id = ep.organization_id limit 1) p on true
  where l.post_id = post and app.can(ep.organization_id, 'feed.write')
  order by l.created_at $$;
revoke execute on function public.post_likers(uuid) from anon, public;
grant execute on function public.post_likers(uuid) to authenticated;

-- ---------------------------------------------------------------------------------------------
-- Notifications: a new post is announced to sms-api (push), the families are subscribed automatically
-- ---------------------------------------------------------------------------------------------
create function app.notify_feed_post() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  perform pg_notify('sms_notify', json_build_object(
    'type', 'feed_post', 'post_id', new.id, 'event_id', new.event_id, 'organization_id', new.organization_id, 'by', auth.uid())::text);
  return new;
end $$;
create trigger notify after insert on public.event_posts for each row execute function app.notify_feed_post();

-- accounts of one person and of the guardians of their households
create function app.person_family_accounts(person uuid) returns setof uuid language sql stable security definer set search_path = '' as $$
  select pe.account_id from public.persons pe
  where pe.account_id is not null and (
    pe.id = person
    or pe.id in (select g.person_id from public.household_members h
                 join public.household_members g on g.household_id = h.household_id and g.role = 'guardian'
                 where h.person_id = person)) $$;

-- everyone who belongs to an event's audience, as accounts
create function app.event_family_accounts(event uuid) returns setof uuid language sql stable security definer set search_path = '' as $$
  select distinct app.person_family_accounts(x.person) from (
    select r.person_id as person from public.event_registrations r
    where r.event_id = event and r.status = 'registered' and r.person_id is not null
    union
    select m.person_id from public.event_groups eg
    join public.group_memberships m on m.group_id in (select app.group_subtree(eg.group_id))
    where eg.event_id = event) x $$;

create function app.subscribe_on_feed() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.feed_enabled and not old.feed_enabled then
    insert into public.feed_subscriptions (organization_id, event_id, account_id)
    select new.organization_id, new.id, a from app.event_family_accounts(new.id) a
    on conflict do nothing;
  end if;
  return null;
end $$;
create trigger subscribe_feed after update of feed_enabled on public.events for each row execute function app.subscribe_on_feed();

create function app.subscribe_on_registration() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.status = 'registered' and new.person_id is not null and app.feed_open(new.event_id) then
    insert into public.feed_subscriptions (organization_id, event_id, account_id)
    select new.organization_id, new.event_id, a from app.person_family_accounts(new.person_id) a
    on conflict do nothing;
  end if;
  return null;
end $$;
create trigger subscribe_feed after insert or update of status, person_id on public.event_registrations
  for each row execute function app.subscribe_on_registration();

revoke execute on function app.guard_post_author(), app.count_likes(), app.notify_feed_post(), app.person_family_accounts(uuid),
  app.event_family_accounts(uuid), app.subscribe_on_feed(), app.subscribe_on_registration() from anon, authenticated, public;
