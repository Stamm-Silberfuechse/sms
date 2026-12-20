-- Migration 0058: profile picture and group picture for every group (#193).
-- Both live in the bucket "avatars" under <organization>/groups/<group>/<file>.jpg (the profile picture also as -sm copy).
-- Everyone in the organization sees them, who may edit groups (groups.write) changes them.
alter table public.groups add column photo_path text, add column banner_path text;

create or replace function app.can_read_object(bucket text, path text) returns boolean language sql stable security definer set search_path = '' as $$
  select case bucket
    when 'avatars' then case when split_part(path, '/', 2) = 'groups' then app.is_member(app.path_uuid(path, 1))
                             else app.can_read_person(app.path_uuid(path, 1), app.path_uuid(path, 2)) end
    when 'events' then app.is_member(app.path_uuid(path, 1))
    when 'fundsachen' then app.is_member(app.path_uuid(path, 1))
    when 'gallery' then app.is_member(app.path_uuid(path, 1))
    when 'mail-attachments' then app.can(app.path_uuid(path, 1), 'mails.write') or app.can(app.path_uuid(path, 1), 'mails.approve')
    else false end
  and app.path_uuid(path, 1) is not null $$;

create or replace function app.can_write_object(bucket text, path text) returns boolean language sql stable security definer set search_path = '' as $$
  select case bucket
    when 'avatars' then case when split_part(path, '/', 2) = 'groups' then app.can(app.path_uuid(path, 1), 'groups.write')
      else app.can(app.path_uuid(path, 1), 'persons.write')
        or (app.can_act_for(app.path_uuid(path, 2))
            and exists (select 1 from public.persons p where p.id = app.path_uuid(path, 2) and p.organization_id = app.path_uuid(path, 1))) end
    when 'events' then app.can(app.path_uuid(path, 1), 'events.write')
    when 'fundsachen' then app.can(app.path_uuid(path, 1), 'fundsachen.write')
    when 'gallery' then app.can_upload_photos(app.path_uuid(path, 1))
    when 'mail-attachments' then app.can(app.path_uuid(path, 1), 'mails.write')
    else false end
  and app.path_uuid(path, 1) is not null $$;

-- in use: the pictures of groups (with their -sm copies)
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
    lateral (values (g.path), (g.thumbnail_path), (regexp_replace(g.path, '\.jpg$', '-md.jpg'))) x(p) where g.organization_id = org
$$;

-- the file browser names the group a picture belongs to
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
               and r.full_name in (gp.path, gp.thumbnail_path, regexp_replace(gp.path, '\.jpg$', '-md.jpg')) limit 1)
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
