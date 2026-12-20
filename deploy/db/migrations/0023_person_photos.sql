-- The photos a member is tagged on, for the member's photo page. security invoker on purpose: the row-level
-- security of photo_faces decides who sees tags (faces.read, gallery managers, the tagged person's family),
-- everybody else gets an empty list.
create function public.person_photos(person uuid)
returns table (photo_id uuid, gallery_id uuid, gallery_title text, event_id uuid, event_starts_at timestamptz,
               thumbnail_path text, path text, taken_at timestamptz, review public.photo_review,
               faces_status public.photo_faces_status, faces_checked boolean, gallery_published boolean)
language sql stable security invoker set search_path = '' as $$
  select p.id, g.id, g.title, g.event_id, e.starts_at, p.thumbnail_path, p.path, p.taken_at, p.review,
         p.faces_status, p.faces_checked, g.published
  from public.photo_faces f
  join public.gallery_photos p on p.id = f.photo_id
  join public.galleries g on g.id = p.gallery_id
  left join public.events e on e.id = g.event_id
  where f.person_id = person and f.confirmed and p.review <> 'blocked'
  order by coalesce(p.taken_at, p.created_at) desc $$;
grant execute on function public.person_photos(uuid) to authenticated;
