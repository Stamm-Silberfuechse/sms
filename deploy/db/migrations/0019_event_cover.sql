-- Cover image of an event. The cover is always a photo of the event's gallery, so tagging and the
-- members' photo consent decide whether it may be shown on public pages (app.cover_is_public).
alter table public.events
  add column cover_photo_id uuid,
  add column cover_path text,          -- copies of the photo's paths, so lists need no join
  add column cover_thumb_path text,
  add column cover_focus_y real not null default 0.5 check (cover_focus_y between 0 and 1),
  add foreign key (organization_id, cover_photo_id) references public.gallery_photos (organization_id, id)
    on delete set null (cover_photo_id);

-- keeps the copied paths in step with the photo; deleting the photo sets cover_photo_id to null,
-- which fires this trigger too
create function app.sync_event_cover() returns trigger language plpgsql as $$
begin
  if tg_op = 'INSERT' or new.cover_photo_id is distinct from old.cover_photo_id then
    select p.path, p.thumbnail_path into new.cover_path, new.cover_thumb_path
    from public.gallery_photos p where p.id = new.cover_photo_id;
    if new.cover_photo_id is null then
      new.cover_path := null;
      new.cover_thumb_path := null;
    end if;
  end if;
  return new;
end $$;
create trigger sync_cover before insert or update of cover_photo_id on public.events
  for each row execute function app.sync_event_cover();

-- the cover may be shown publicly when the photo would be public apart from its gallery being published
create function app.cover_is_public(event uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.events e join public.gallery_photos p on p.id = e.cover_photo_id
    where e.id = event and p.review = 'approved' and p.faces_status in ('none', 'consented')
      and not exists (select 1 from public.photo_faces f left join public.persons pe on pe.id = f.person_id
                      where f.photo_id = p.id and (f.identity = 'unknown' or not f.confirmed
                                                   or (f.identity = 'person' and not pe.photo_consent)))) $$;
grant execute on function app.cover_is_public(uuid) to service_role;
revoke execute on function app.cover_is_public(uuid) from anon, public;
