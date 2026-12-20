# 07 Live feed for events (posts with likes, no comments)

## Goal

During a long trip (e.g. three weeks of Großfahrt) the leaders post short updates with photos,
and the **participants and their families** follow them in the app, get a push notification for new
posts and can "like" them. Other members don't see the feed (decision of the user).
No comments. Only Administration, Stammesführung and Führungsrunde write (new permission
`feed.write`). The feed is switched on per event and is **off by default**.

## Data (migration `0023_event_feed.sql`)

```sql
create or replace function app.permission_keys() … -- restate the full list from 0017 and add 'feed.write'

alter table public.events add column feed_enabled boolean not null default false;

create table public.event_posts (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  event_id uuid not null,
  author_account uuid not null default auth.uid(),          -- who posted (for rights)
  author_person_id uuid,                                    -- shown name and avatar (the author's person, if any)
  body text not null default '' check (length(body) <= 4000),
  pinned boolean not null default false,
  like_count integer not null default 0,                    -- maintained by trigger; likers stay private
  created_at timestamptz not null default now(),
  updated_at timestamptz,
  updated_by uuid,
  unique (organization_id, id),
  foreign key (organization_id, event_id) references public.events (organization_id, id) on delete cascade,
  foreign key (organization_id, author_person_id) references public.persons (organization_id, id) on delete set null (author_person_id)
);
create index event_posts_event on public.event_posts (event_id, created_at desc);
-- no app.touch() here: like_count updates must not look like edits; the app sets updated_at/updated_by when the text changes

-- photos of a post are gallery photos of the event (tagging, consent, publishing apply). NOTE: gallery
-- photos are readable by all members (existing rule), so the photos of a feed post are visible in the
-- gallery to everyone; the feed text is not. That's intended: the gallery is the shared archive. Tell the
-- user in the composer hint ("Fotos erscheinen auch in der Galerie des Termins").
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

-- who gets a push for new posts of an event
create table public.feed_subscriptions (
  organization_id uuid not null,
  event_id uuid not null,
  account_id uuid not null default auth.uid() references public.accounts on delete cascade,
  created_at timestamptz not null default now(),
  primary key (event_id, account_id),
  foreign key (organization_id, event_id) references public.events (organization_id, id) on delete cascade
);
```

### Rules

```sql
alter table public.event_posts enable row level security;
alter table public.post_likes enable row level security;
alter table public.feed_subscriptions enable row level security;

create function app.feed_open(event uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.events where id = event and feed_enabled) $$;

-- who belongs to an event's feed: participants (registered, or members of the event's groups incl.
-- subgroups) and their guardians; i.e. the current login may act for such a person, or is one
create function app.group_subtree(root uuid) returns setof uuid language sql stable security definer set search_path = '' as $$
  with recursive below as (
    select id from public.groups where id = root
    union select g.id from public.groups g join below b on g.parent_id = b.id)
  select id from below $$;

create function app.in_feed_audience(event uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.event_registrations r
    where r.event_id = event and r.status = 'registered' and r.person_id is not null and app.can_act_for(r.person_id))
  or exists (
    select 1 from public.event_groups eg
    join public.group_memberships m on m.group_id in (select app.group_subtree(eg.group_id))
    where eg.event_id = event and app.can_act_for(m.person_id)) $$;
grant execute on function app.group_subtree(uuid), app.in_feed_audience(uuid) to authenticated, service_role;

-- events whose feed the current login may read (switched on, and audience or writer); the home card,
-- the event page card and the calendar chip use it, so nobody outside the audience even sees that a feed exists
create function public.my_feeds() returns table (event_id uuid, title text, starts_at timestamptz, ends_at timestamptz, all_day boolean)
language sql stable security invoker set search_path = '' as $$
  select e.id, e.title, e.starts_at, e.ends_at, e.all_day from public.events e
  where e.feed_enabled and (app.in_feed_audience(e.id) or app.can(e.organization_id, 'feed.write')) $$;
grant execute on function public.my_feeds() to authenticated;

-- the audience reads the feed while it's on; writers always (also to clean up after switching it off)
create policy read on public.event_posts for select to authenticated
  using (app.can(organization_id, 'feed.write') or (app.feed_open(event_id) and app.in_feed_audience(event_id)));
create policy add on public.event_posts for insert to authenticated
  with check (app.can(organization_id, 'feed.write') and app.feed_open(event_id) and author_account = auth.uid());
-- writers moderate each other's posts (a team writes the feed)
create policy edit on public.event_posts for update to authenticated
  using (app.can(organization_id, 'feed.write')) with check (app.can(organization_id, 'feed.write'));
create policy remove on public.event_posts for delete to authenticated using (app.can(organization_id, 'feed.write'));

-- likes: everyone sees only their own; counts come from event_posts.like_count
create policy read on public.post_likes for select to authenticated using (account_id = auth.uid());
create policy add on public.post_likes for insert to authenticated
  with check (account_id = auth.uid()
              and exists (select 1 from public.event_posts p where p.id = post_id and app.feed_open(p.event_id)
                          and (app.in_feed_audience(p.event_id) or app.can(p.organization_id, 'feed.write'))));
create policy remove on public.post_likes for delete to authenticated using (account_id = auth.uid());

create policy own on public.feed_subscriptions for all to authenticated
  using (account_id = auth.uid())
  with check (account_id = auth.uid() and (app.in_feed_audience(event_id) or app.can(organization_id, 'feed.write')));
```

`like_count`: trigger `after insert or delete on post_likes` (security definer) runs
`update event_posts set like_count = like_count ± 1`. Because `edit` on `event_posts` is for writers
only, the trigger function must be security definer. Make sure `app.touch()` doesn't change
`updated_at` for these count-only updates: in the trigger function, set a local flag
(`set_config('sms.counting', 'on', true)`) and let `app.touch()` skip when it's set – or simpler,
don't attach `touch` to `event_posts` and set `updated_at` in the app when the text is edited.
**Do the simpler one.**

Names of likers for writers: `public.post_likers(post uuid) returns table(name text)` security
definer, only for `app.can(org, 'feed.write')`, names from the likers' persons (`first_name` +
initial of `last_name`) or account name.

### Notifications

- Trigger `after insert on event_posts`: `pg_notify('sms_notify', json_build_object('type', 'feed_post',
  'post_id', new.id, 'event_id', new.event_id, 'organization_id', new.organization_id, 'by', auth.uid())::text)`.
- `deploy/api/src/push.js` `listenForNotifications`: add a `feed_post` branch (same shape as
  `mail_pending`): read the event title and post body as service, recipients = `feed_subscriptions`
  of the event minus the author, payload `{ title: 'Neu: <event title>', body: <first 120 chars of
  the body or "Neue Fotos">, url: '/termine/<event_id>/feed' }`, `push.sendToAccounts`.
- **Automatic subscriptions** (default answer to open question 2): when `feed_enabled` turns on
  (trigger `after update of feed_enabled on events`), insert subscriptions (`on conflict do nothing`)
  for the accounts of:
  - persons registered for the event (`event_registrations.status = 'registered'`, `person_id` →
    `persons.account_id`) and their guardians (`household_members` guardian of the same household →
    `persons.account_id`);
  - persons attending by group: members of the event's groups and subgroups, and their guardians.
  Also on `insert into event_registrations` while the feed is on (trigger). Use one helper
  `app.event_family_accounts(event uuid) returns setof uuid` (security definer, revoked from users).
  Users can unsubscribe with the bell on the feed page.

## Permission and config

- `feed.write` in `app.permission_keys()`, `src/types/db.ts`, `src/utils/permissions.ts` (area
  `{ key: 'feed', label: 'Live-Feed', hint: 'Beiträge während Fahrten (lesen alle Mitglieder)', read: null, write: 'feed.write' }`),
  roles `stafue` and `fuehrungsrunde` in both config files; `admin` has `all`. Run `provision`.

## UI

### Switching it on

`EventEditDialog.vue`: after the registration section, a section "Live-Feed" with a switch
"Live-Feed für Eltern und Mitglieder" (default off) and the hint "Während der Fahrt kurze Beiträge
mit Fotos posten; die Teilnehmenden und ihre Familien sehen sie in der App und bekommen eine Benachrichtigung. Nur
Administration, Stammesführung und Führungsrunde schreiben." Shown for single events (not series).
Saves `feed_enabled`.

### Feed page `/termine/:id/feed` (route `event-feed`, `pages/calendar/Feed.vue`)

- `PageTitle` "Live: <event title>", back to the event; in the actions a bell toggle
  (`mdi-bell-ring-outline` / `mdi-bell-off-outline`, tooltip "Benachrichtigungen für diese Fahrt")
  that inserts/deletes the own `feed_subscriptions` row; if the device has no push subscription
  (`usePush().subscribed`), turning the bell on also asks to enable push (reuse the settings logic).
- **Composer** (writers only, `components/feed/PostComposer.vue`), at the top:
  - `v-textarea` auto-grow, counter 2000 (soft limit; DB allows 4000), placeholder "Was ist heute passiert?";
  - "Fotos" button (`input type=file multiple accept="image/*"`), thumbnails of the chosen files
    with a remove ×; up to 20;
  - hint line (small): "Keine Nachnamen von Kindern; Fotos sehen nur Mitglieder.";
  - "Posten": upload the photos with the existing `uploadPhoto()` into the event's gallery
    (`galleryForEvent`), photographer = the author's person (plan 05 metadata if present), then
    insert the post, then `update gallery_photos set post_id = <post> where id in (…)`. Show progress
    ("Foto 3 von 8"). On failure keep the text and the not-yet-uploaded files so "Erneut versuchen"
    works (spotty network on trips);
  - draft text kept in `localStorage` (`sms-feed-draft-<eventId>`).
- **Posts** (`components/feed/PostCard.vue`), newest first, pinned ones first:
  - header: author avatar (`PersonAvatar`) + name, relative time ("vor 2 Std.", absolute date on
    hover; `formatDistanceToNow` with `de` locale), "angeheftet" chip when pinned;
  - body: plain text with line breaks and clickable links (escape HTML, then linkify like
    `textToHtml` in the API – write `src/utils/text.ts` `linkify()` with tests);
  - photos: 1 → full width (max 520 px high, `object-fit: cover`); 2 → two columns; 3 → one big +
    two small; 4+ → 2×2 grid with "+N" on the last tile; tap opens `PhotoLightbox` over the post's
    photos (signed URLs, thumbnails first, full size on demand);
  - footer: like button (`mdi-heart-outline` / `mdi-heart` in primary, count), toggles the own
    `post_likes` row optimistically; writers see "Gefällt: Anna B., Tim K. …" on click of the
    count (`post_likers`);
  - menu (writers): "Bearbeiten" (text only, dialog), "Anheften"/"Lösen", "Löschen" (confirm with a
    checkbox "Fotos auch aus der Galerie löschen", default off; otherwise the photos stay in the
    gallery with `post_id` null).
- **Loading:** 20 posts at a time (`created_at < cursor`), "Ältere laden" button at the end
  (infinite scroll is optional). Realtime: subscribe to `event_posts` (filter `event_id=eq.<id>`) for
  inserts/updates/deletes and to `gallery_photos` inserts with `post_id` of shown posts; when new posts
  arrive while the user scrolled down, show a pill "N neue Beiträge" at the top that scrolls up.

### Event page and overview

- `pages/calendar/Event.vue`: when `feed_enabled`, a card "Live" near the top (above registrations
  while the event is running, i.e. `starts_at <= now <= lastDay + 1 day`; otherwise below the
  report) showing the newest 2 posts (`PostCard` compact: text clamped to 4 lines, max 4 photos)
  and buttons "Zum Feed (N Beiträge)" and, for writers, "Beitrag schreiben" (opens the feed page
  with the composer focused).
- `pages/Home.vue`: a card "Live" (icon `mdi-broadcast`) listing the events from `rpc('my_feeds')` that are
  running or ended less than 3 days ago, each with the newest post's first line and time, linking
  to the feed. Hidden when there are none.
- Calendar list (`pages/calendar/Index.vue`): a small chip "Live" (`mdi-broadcast`, color
  `error`, pulsing dot) on events that are in `my_feeds` while they run (so only the audience sees it).
- Event page card "Live": shown only when the event is in `my_feeds` (the page loads `my_feeds` once and
  checks the id); the feed route redirects to the event page when it isn't ("Dieser Live-Feed ist nicht für dich.").

## Tests

- pgTAP `feed.test.sql`:
  - the audience: a guardian of a child registered for the event, a guardian of a member of one of the
    event's groups, a member of a **subgroup** of an event group, and the participant themselves read the
    feed; an unrelated member reads nothing and `my_feeds()` doesn't list the event for them;
  - posting needs `feed.write` and an enabled feed;
  - a parent can't post or edit;
  - members read posts only while the feed is on, writers always;
  - likes: once per account, own likes only visible, `like_count` follows inserts/deletes;
  - `post_likers` only for writers;
  - enabling the feed subscribes the accounts of a registered child's guardian and of a group
    member; a new registration while on subscribes too.
- Node test for the `feed_post` branch of push (mock `push.sendToAccounts`, check recipients exclude
  the author and the URL).
- Vitest: `linkify`, the photo layout choice for 1/2/3/4+ photos (pure function).
- e2e `14-feed.mjs`:
  - the stafue switches the feed on in the event dialog (past-now-running event: starts yesterday,
    ends in 3 days), posts a text with two photos;
  - the parent (child in the event's group) sees the "Live" card on the event page and on the home page, opens the feed,
    likes the post (count 1, heart filled), has no composer, sees the bell on (auto-subscribed
    because the child is in the event's group);
  - the stafue pins and edits the post; the parent sees the change after reload;
  - an account without a child in the event or its groups (the Führungsrunde test account, which has no
    child there; it has no `feed.write` check needed because it's only a reader here: give it no role
    beyond what it has) **doesn't** see the card, the feed or the post (REST read returns 0 rows), while the
    parent account of a child in the event's group does;
  - check `feed_subscriptions` via REST as the parent (own row exists).
  Extend `e2e/accounts.py` cleanup: posts of E2E events go with the events (cascade); likes and
  subscriptions of e2e accounts go with the accounts (cascade on accounts).

## Acceptance

- Feed off by default; only the three roles post; only participants' families (and writers) read; likes without comments;
  push to subscribed families; photos land in the event's gallery (tagging and consent apply).
- Works well on a phone with a weak connection (draft kept, uploads retry, progress shown).
