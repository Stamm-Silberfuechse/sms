-- Smaller copies of images are stored next to the original by naming convention (no extra columns):
--   avatars   <id>.jpg  (512 px)    <id>-sm.jpg    (128 px, lists and chips)
--   gallery   <id>.jpg  (2048 px)   <id>-thumb.jpg (480 px, in thumbnail_path)   <id>-md.jpg (1024 px, photo wall)
-- They belong to their original: the storage overview must not call them orphans.
create or replace function app.referenced_objects(org uuid) returns table (bucket text, name text)
language sql stable security definer set search_path = '' as $$
  select 'avatars', x.p from public.persons p,
    lateral (values (p.photo_path), (regexp_replace(p.photo_path, '\.jpg$', '-sm.jpg'))) x(p)
    where p.organization_id = org and p.photo_path is not null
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
