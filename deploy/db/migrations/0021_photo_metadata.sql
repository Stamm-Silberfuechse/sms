-- Photo metadata (photographer, where the capture time came from, camera, original file name) and the
-- Chronik: which events appear in the history (a default per calendar, overridable per event), a motto per
-- year, and two RPCs for the overview.
alter table public.gallery_photos
  add column photographer_person_id uuid,
  add column photographer_name text not null default '',
  add column taken_at_source text not null default 'file' check (taken_at_source in ('exif', 'video', 'file', 'manual')),
  add column camera text not null default '',
  add column original_name text not null default '',
  add foreign key (organization_id, photographer_person_id) references public.persons (organization_id, id)
    on delete set null (photographer_person_id);
update public.gallery_photos set taken_at_source = 'exif' where taken_at is not null;

alter table public.calendars add column in_chronik boolean not null default true;
alter table public.events add column in_chronik boolean;  -- null = follow the calendar

create function app.event_in_chronik(e public.events) returns boolean language sql stable as $$
  select coalesce(e.in_chronik, (select c.in_chronik from public.calendars c where c.id = e.calendar_id), true) $$;
grant execute on function app.event_in_chronik(public.events) to authenticated;

create table public.chronik_mottos (
  organization_id uuid not null references public.organizations on delete cascade,
  year integer not null check (year between 1900 and 2200),
  motto text not null default '',
  primary key (organization_id, year)
);
alter table public.chronik_mottos enable row level security;
create policy read on public.chronik_mottos for select to authenticated using (app.is_member(organization_id));
create policy write on public.chronik_mottos for all to authenticated
  using (app.can(organization_id, 'galleries.write')) with check (app.can(organization_id, 'galleries.write'));

-- camera clock was off: shift the capture time of several photos at once (RLS decides which may be changed)
create function public.shift_photo_times(photos uuid[], minutes integer) returns integer
language sql security invoker set search_path = '' as $$
  with done as (
    update public.gallery_photos set taken_at = taken_at + make_interval(mins => minutes), taken_at_source = 'manual'
    where id = any (photos) and taken_at is not null returning 1)
  select count(*)::integer from done $$;
grant execute on function public.shift_photo_times(uuid[], integer) to authenticated;

create function public.chronik(org uuid, year integer)
returns table (event_id uuid, title text, starts_at timestamptz, ends_at timestamptz, all_day boolean,
               location text, groups uuid[], calendar_id uuid, gallery_id uuid, photo_count integer,
               cover_path text, has_report boolean, published boolean)
language sql stable security invoker set search_path = '' as $$
  with photos as (
    select p.gallery_id, count(*)::integer as n, min(p.thumbnail_path) filter (where p.review = 'approved') as any_thumb
    from public.gallery_photos p
    where p.organization_id = org and p.review <> 'blocked'
    group by p.gallery_id
  )
  select e.id, e.title, e.starts_at, e.ends_at, e.all_day, e.location,
         array(select eg.group_id from public.event_groups eg where eg.event_id = e.id), e.calendar_id,
         g.id, coalesce(ph.n, 0),
         coalesce(e.cover_thumb_path,
                  (select c.thumbnail_path from public.gallery_photos c where c.id = g.cover_photo_id),
                  ph.any_thumb),
         e.report_html <> '', coalesce(g.published, false)
  from public.events e
  left join public.galleries g on g.event_id = e.id
  left join photos ph on ph.gallery_id = g.id
  where e.organization_id = org
    and e.starts_at < now()
    and extract(year from e.starts_at at time zone 'Europe/Berlin') = chronik.year
    and app.event_in_chronik(e)
  order by e.starts_at $$;
grant execute on function public.chronik(uuid, integer) to authenticated;

create function public.chronik_years(org uuid)
returns table (year integer, entries integer, motto text)
language sql stable security invoker set search_path = '' as $$
  select y.year, y.entries, coalesce(c.motto, '')
  from (select extract(year from e.starts_at at time zone 'Europe/Berlin')::integer as year, count(*)::integer as entries
        from public.events e
        where e.organization_id = org and e.starts_at < now() and app.event_in_chronik(e)
        group by 1) y
  left join public.chronik_mottos c on c.organization_id = org and c.year = y.year
  order by y.year desc $$;
grant execute on function public.chronik_years(uuid) to authenticated;
