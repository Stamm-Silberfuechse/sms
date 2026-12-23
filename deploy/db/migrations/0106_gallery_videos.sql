-- Migration 0106: videos in galleries (#4). A video is a row of gallery_photos like a photo, so review, tagging, photo consent,
-- publishing (app.photo_is_public), the change history and the storage overview apply unchanged:
--   path            <org>/<gallery>/<id>.mp4|.mov|.webm   the file as recorded (no transcoding), uploaded resumably (TUS)
--   thumbnail_path  <id>-thumb.jpg                        poster frame, 480 px (made by the browser at upload)
--   (by name)       <id>-md.jpg                           poster frame, 1024 px (the photo wall, the lightbox, an event cover)
-- People are tagged on the poster frame.
alter table public.gallery_photos
  add column kind text not null default 'photo' check (kind in ('photo', 'video')),
  add column mime_type text not null default 'image/jpeg',
  add column duration real check (duration is null or duration >= 0);
alter table public.gallery_photos
  add constraint gallery_photos_video_file check (
    (kind = 'video') = (path ~* '\.(mp4|mov|webm)$')
    and (kind = 'photo' or mime_type in ('video/mp4', 'video/quicktime', 'video/webm'))),
  add constraint gallery_photos_duration check (kind = 'video' or duration is null);
comment on column public.gallery_photos.kind is 'photo or video; a video''s path is the original file, its thumbnail the poster frame';
comment on column public.gallery_photos.duration is 'length of a video in seconds';

-- the bucket takes videos up to 500 MB (FILE_SIZE_LIMIT of the storage service has to allow that too)
update storage.buckets set
  allowed_mime_types = array['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'video/mp4', 'video/quicktime', 'video/webm'],
  file_size_limit = 500 * 1024 * 1024
  where id = 'gallery';

create or replace function app.object_ext_ok(bucket text, path text) returns boolean language sql immutable set search_path = '' as $$
  select coalesce(case
    when bucket in ('avatars', 'fundsachen') then ext in ('jpg', 'jpeg', 'png', 'webp', 'gif')
    when bucket = 'gallery' then ext in ('jpg', 'jpeg', 'png', 'webp', 'gif', 'mp4', 'mov', 'webm')
    when bucket in ('events', 'mail-attachments') then ext in ('jpg', 'jpeg', 'png', 'webp', 'gif', 'pdf', 'txt', 'csv', 'doc', 'docx', 'xls', 'xlsx', 'ppt', 'pptx', 'odt', 'ods', 'odp')
    else false end, false)
  from (select lower(substring(path from '\.([^./]+)$')) as ext) x $$;

-- the medium copy of a gallery file: "<id>.jpg" or "<id>.mp4" -> "<id>-md.jpg"
create function app.gallery_medium(p text) returns text language sql immutable set search_path = '' as $$
  select regexp_replace(p, '\.[^./]+$', '-md.jpg') $$;
revoke all on function app.gallery_medium(text) from public;
grant execute on function app.gallery_medium(text) to authenticated, service_role;

-- kind and type of a file are fixed after upload, like its paths (0064)
create or replace function app.guard_photo_files() returns trigger language plpgsql as $$
begin
  if coalesce(auth.role(), '') in ('', 'service_role') then
    return new;
  end if;
  if tg_op = 'UPDATE' then
    if new.path is distinct from old.path or new.thumbnail_path is distinct from old.thumbnail_path
       or new.organization_id is distinct from old.organization_id or new.created_by is distinct from old.created_by
       or new.kind is distinct from old.kind or new.mime_type is distinct from old.mime_type then
      raise exception 'Die Datei eines Fotos lässt sich nicht austauschen' using errcode = '42501';
    end if;
    if new.gallery_id is distinct from old.gallery_id and not app.can(new.organization_id, 'galleries.write') then
      raise exception 'Fotos in eine andere Galerie verschieben dürfen nur Galerie-Verantwortliche' using errcode = '42501';
    end if;
  elsif not (app.photo_path_ok(new.organization_id, new.path) and app.photo_path_ok(new.organization_id, new.thumbnail_path)) then
    raise exception 'Der Pfad des Fotos gehört nicht in diese Organisation' using errcode = '42501';
  end if;
  return new;
end $$;

-- a video as event cover shows its poster frame
create or replace function app.sync_event_cover() returns trigger language plpgsql as $$
begin
  if tg_op = 'INSERT' or new.cover_photo_id is distinct from old.cover_photo_id then
    select case when p.kind = 'video' then app.gallery_medium(p.path) else p.path end, p.thumbnail_path
      into new.cover_path, new.cover_thumb_path
    from public.gallery_photos p where p.id = new.cover_photo_id;
    if new.cover_photo_id is null then
      new.cover_path := null;
      new.cover_thumb_path := null;
    end if;
  end if;
  return new;
end $$;

-- in use: a video's poster copies count like a photo's copies (storage overview, cleanup)
create or replace function app.referenced_objects(org uuid) returns table (bucket text, name text)
language sql stable security definer set search_path = '' as $$
  select 'avatars', x.p from public.persons p,
    lateral (values (p.photo_path), (regexp_replace(p.photo_path, '\.jpg$', '-sm.jpg'))) x(p)
    where p.organization_id = org and p.photo_path is not null
  union all
  select 'avatars', x.p from public.groups g,
    lateral (values (g.photo_path), (regexp_replace(g.photo_path, '\.jpg$', '-sm.jpg')), (g.banner_path), (regexp_replace(g.banner_path, '\.jpg$', '-sm.jpg'))) x(p)
    where g.organization_id = org and x.p is not null
  union all
  select 'events', a ->> 'path' from public.events e, jsonb_array_elements(e.attachments) a where e.organization_id = org
  union all
  select 'mail-attachments', a ->> 'path' from public.mails m, jsonb_array_elements(m.attachments) a where m.organization_id = org
  union all
  select 'fundsachen', x.p from public.fundsachen f, jsonb_array_elements(f.media) m,
    lateral (values (m ->> 'path'), (m ->> 'thumbnail_path')) x(p) where f.organization_id = org
  union all
  select 'gallery', x.p from public.gallery_photos g,
    lateral (values (g.path), (g.thumbnail_path), (app.gallery_medium(g.path))) x(p) where g.organization_id = org
$$;

-- the file browser names the gallery of a video's poster copies too
create or replace function public.media_list(org uuid, bucket text, prefix text default '')
returns table (kind text, name text, size bigint, files integer, mime text, created_at timestamptz,
               uploader text, used_by jsonb)
language plpgsql stable security definer set search_path = '' as $$
declare
  base text := org::text || '/' || case when prefix = '' then '' else rtrim(prefix, '/') || '/' end;
begin
  if not app.can(org, 'media.read') then
    raise exception 'Dafür fehlt dir die Berechtigung.' using errcode = '42501';
  end if;
  if bucket not in ('avatars', 'events', 'mail-attachments', 'fundsachen', 'gallery') then
    raise exception 'Unbekannter Speicherort.' using errcode = '22023';
  end if;
  return query
  with rel as (
    select substr(o.name, length(base) + 1) as rest, o.name as full_name, coalesce((o.metadata ->> 'size')::bigint, 0) as sz,
           o.metadata ->> 'mimetype' as mt, o.created_at as at, o.owner_id as owner
    from storage.objects o where o.bucket_id = bucket and starts_with(o.name, base))
  select 'folder', split_part(r.rest, '/', 1), sum(r.sz)::bigint, count(*)::integer, null::text, max(r.at), null::text, null::jsonb
  from rel r where position('/' in r.rest) > 0 group by split_part(r.rest, '/', 1)
  union all
  select 'file', r.rest, r.sz, 1, r.mt, r.at,
         (select coalesce(nullif(a.name, ''), nullif(a.email, '')) from public.accounts a where a.id::text = r.owner),
         case bucket
           when 'avatars' then coalesce(
             (select jsonb_build_object('type', 'person', 'id', p.id, 'label', p.first_name || ' ' || p.last_name)
               from public.persons p where p.organization_id = org
                 and r.full_name in (p.photo_path, regexp_replace(p.photo_path, '\.jpg$', '-sm.jpg')) limit 1),
             (select jsonb_build_object('type', 'group', 'id', g.id, 'label', g.name)
               from public.groups g where g.organization_id = org
                 and r.full_name in (g.photo_path, regexp_replace(g.photo_path, '\.jpg$', '-sm.jpg'),
                                     g.banner_path, regexp_replace(g.banner_path, '\.jpg$', '-sm.jpg')) limit 1))
           when 'gallery' then (select jsonb_build_object('type', 'gallery', 'id', g.id, 'label', g.title)
             from public.gallery_photos gp join public.galleries g on g.id = gp.gallery_id
             where gp.organization_id = org
               and r.full_name in (gp.path, gp.thumbnail_path, app.gallery_medium(gp.path)) limit 1)
           when 'events' then (select jsonb_build_object('type', 'event', 'id', e.id, 'label', e.title)
             from public.events e where e.organization_id = org
               and e.attachments @> jsonb_build_array(jsonb_build_object('path', r.full_name)) limit 1)
           when 'mail-attachments' then (select jsonb_build_object('type', 'mail', 'id', m.id, 'label', m.subject)
             from public.mails m where m.organization_id = org
               and m.attachments @> jsonb_build_array(jsonb_build_object('path', r.full_name)) limit 1)
           when 'fundsachen' then (select jsonb_build_object('type', 'fundsache', 'id', f.id, 'label', f.title)
             from public.fundsachen f where f.organization_id = org
               and (f.media @> jsonb_build_array(jsonb_build_object('path', r.full_name))
                    or f.media @> jsonb_build_array(jsonb_build_object('thumbnail_path', r.full_name))) limit 1)
         end
  from rel r where position('/' in r.rest) = 0
  order by 1 desc, 2;
end $$;
revoke execute on function public.media_list(uuid, text, text) from anon, public;
grant execute on function public.media_list(uuid, text, text) to authenticated;
