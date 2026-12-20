-- Photos: consent, galleries of events, publishing. Plan for face recognition: docs/media-and-faces.md
--
-- A photo is public only when its gallery is published AND the photo is reviewed AND it shows no
-- recognizable person, or only persons whose photo consent is on record. Today a reviewer sets
-- faces_status by hand; the face recognition worker (planned) will fill photo_faces and set it.

-- consent to being shown in published photos (given by the person or a guardian)
alter table public.persons add column photo_consent boolean not null default false;
alter table public.persons add column photo_consent_at timestamptz;

create function app.track_photo_consent() returns trigger language plpgsql as $$
begin
  if new.photo_consent is distinct from old.photo_consent then
    new.photo_consent_at := case when new.photo_consent then now() end;
  end if;
  return new;
end $$;
create trigger track_photo_consent before update of photo_consent on public.persons
  for each row execute function app.track_photo_consent();

-- new permission: manage galleries (review, publish, delete any photo)
create or replace function app.permission_keys() returns text[] language sql immutable as $$
  select array[
    'all', 'org.admin', 'persons.read', 'persons.write', 'persons.health', 'finance', 'groups.write',
    'events.write', 'mails.write', 'mails.approve', 'fundsachen.write',
    'galleries.write'   -- review and publish photos, manage all galleries
  ]::text[] $$;

create type public.photo_review as enum ('pending', 'approved', 'blocked');
-- unchecked: nobody looked; none: no recognizable person; consented: everyone recognizable has consent;
-- unconsented: someone without consent is recognizable (never public)
create type public.photo_faces_status as enum ('unchecked', 'none', 'consented', 'unconsented');

create table public.galleries (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations on delete cascade,
  event_id uuid,
  title text not null,
  description text not null default '',
  published boolean not null default false,
  published_at timestamptz,
  -- unguessable part of the public link
  public_slug text not null unique default translate(encode(gen_random_bytes(9), 'base64'), '+/', '-_'),
  cover_photo_id uuid,
  created_at timestamptz not null default now(),
  created_by uuid default auth.uid(),
  updated_at timestamptz,
  updated_by uuid,
  unique (organization_id, id),
  unique (event_id),
  foreign key (organization_id, event_id) references public.events (organization_id, id) on delete set null (event_id)
);

create table public.gallery_photos (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  gallery_id uuid not null,
  path text not null,              -- bucket "gallery": 2048 px JPEG
  thumbnail_path text not null,    -- 480 px JPEG
  width integer,
  height integer,
  size integer,
  taken_at timestamptz,
  caption text not null default '',
  review public.photo_review not null default 'pending',
  faces_status public.photo_faces_status not null default 'unchecked',
  reviewed_by uuid,
  reviewed_at timestamptz,
  created_at timestamptz not null default now(),
  created_by uuid default auth.uid(),
  unique (organization_id, id),
  foreign key (organization_id, gallery_id) references public.galleries (organization_id, id) on delete cascade
);
create index gallery_photos_gallery on public.gallery_photos (gallery_id, taken_at);

-- faces found in a photo (filled by the planned recognition worker or by hand); person_id when matched
create table public.photo_faces (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  photo_id uuid not null,
  box jsonb not null,              -- {"x", "y", "w", "h"} relative to the image (0..1)
  person_id uuid,
  confidence real,
  source text not null default 'manual' check (source in ('manual', 'auto')),
  created_at timestamptz not null default now(),
  foreign key (organization_id, photo_id) references public.gallery_photos (organization_id, id) on delete cascade,
  foreign key (organization_id, person_id) references public.persons (organization_id, id) on delete set null (person_id)
);
create index photo_faces_photo on public.photo_faces (photo_id);

create trigger touch before update on public.galleries for each row execute function app.touch();

-- who may upload: gallery managers, event managers, and group leaders
create function app.can_upload_photos(org uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select app.can(org, 'galleries.write') or app.can(org, 'events.write')
      or exists (select 1 from public.groups g where g.organization_id = org and g.id in (select app.led_group_ids())) $$;

-- public = published gallery, reviewed photo, nobody without consent recognizable
create function app.photo_is_public(p public.gallery_photos) returns boolean language sql stable security definer set search_path = '' as $$
  select p.review = 'approved' and p.faces_status in ('none', 'consented')
     and not exists (select 1 from public.photo_faces f join public.persons pe on pe.id = f.person_id
                     where f.photo_id = p.id and not pe.photo_consent)
     and exists (select 1 from public.galleries g where g.id = p.gallery_id and g.published) $$;

-- reviews are for gallery managers; uploaders may change their own captions only
create function app.guard_photo_review() returns trigger language plpgsql as $$
begin
  if coalesce(auth.role(), '') in ('', 'service_role') or app.can(new.organization_id, 'galleries.write') then
    if new.review is distinct from old.review or new.faces_status is distinct from old.faces_status then
      new.reviewed_by := auth.uid();
      new.reviewed_at := now();
    end if;
    return new;
  end if;
  if new.review is distinct from old.review or new.faces_status is distinct from old.faces_status then
    raise exception 'Fotos freigeben dürfen nur Galerie-Verantwortliche' using errcode = '42501';
  end if;
  return new;
end $$;
create trigger guard_review before update on public.gallery_photos for each row execute function app.guard_photo_review();

alter table public.galleries enable row level security;
alter table public.gallery_photos enable row level security;
alter table public.photo_faces enable row level security;

create policy read on public.galleries for select to authenticated using (app.is_member(organization_id));
create policy add on public.galleries for insert to authenticated with check (app.can_upload_photos(organization_id));
create policy edit on public.galleries for update to authenticated
  using (app.can(organization_id, 'galleries.write')) with check (app.can(organization_id, 'galleries.write'));
create policy remove on public.galleries for delete to authenticated using (app.can(organization_id, 'galleries.write'));

create policy read on public.gallery_photos for select to authenticated using (app.is_member(organization_id));
create policy add on public.gallery_photos for insert to authenticated with check (app.can_upload_photos(organization_id));
create policy edit on public.gallery_photos for update to authenticated
  using (app.can(organization_id, 'galleries.write') or created_by = auth.uid())
  with check (app.can(organization_id, 'galleries.write') or created_by = auth.uid());
create policy remove on public.gallery_photos for delete to authenticated
  using (app.can(organization_id, 'galleries.write') or created_by = auth.uid());

create policy read on public.photo_faces for select to authenticated using (app.can(organization_id, 'galleries.write'));
create policy write on public.photo_faces for all to authenticated
  using (app.can(organization_id, 'galleries.write')) with check (app.can(organization_id, 'galleries.write'));

-- storage: gallery/<org>/<gallery>/<file>
insert into storage.buckets (id, name, public) values ('gallery', 'gallery', false) on conflict (id) do nothing;

create or replace function app.can_read_object(bucket text, path text) returns boolean language sql stable security definer set search_path = '' as $$
  select case bucket
    when 'avatars' then app.can_read_person(app.path_uuid(path, 1), app.path_uuid(path, 2))
    when 'events' then app.is_member(app.path_uuid(path, 1))
    when 'fundsachen' then app.is_member(app.path_uuid(path, 1))
    when 'gallery' then app.is_member(app.path_uuid(path, 1))
    when 'mail-attachments' then app.can(app.path_uuid(path, 1), 'mails.write') or app.can(app.path_uuid(path, 1), 'mails.approve')
    else false end
  and app.path_uuid(path, 1) is not null $$;

create or replace function app.can_write_object(bucket text, path text) returns boolean language sql stable security definer set search_path = '' as $$
  select case bucket
    when 'avatars' then app.can(app.path_uuid(path, 1), 'persons.write')
      or (app.can_act_for(app.path_uuid(path, 2))
          and exists (select 1 from public.persons p where p.id = app.path_uuid(path, 2) and p.organization_id = app.path_uuid(path, 1)))
    when 'events' then app.can(app.path_uuid(path, 1), 'events.write')
    when 'fundsachen' then app.can(app.path_uuid(path, 1), 'fundsachen.write')
    when 'gallery' then app.can_upload_photos(app.path_uuid(path, 1))
    when 'mail-attachments' then app.can(app.path_uuid(path, 1), 'mails.write')
    else false end
  and app.path_uuid(path, 1) is not null $$;

grant execute on function app.can_upload_photos(uuid), app.photo_is_public(public.gallery_photos) to authenticated, service_role;

alter publication supabase_realtime add table public.gallery_photos;
