-- A photo's file is fixed after upload (#255, audit finding SMS-SEC-027). The "edit" rule let the uploader change every column of
-- an approved photo, so path / thumbnail_path could point to another file after the review (and the public gallery signs that path
-- with the service key). And any logged-in group leader could replace or delete every file in the bucket "gallery".
--  * gallery_photos: path, thumbnail_path, organization_id and created_by don't change after the insert (the backend may,
--    e.g. for the thumbnail backfill); the gallery changes only with galleries.write.
--  * paths written by a logged-in user have to be <own organization>/<folder>/<file> without "." and ".." parts.
--  * storage: files in "gallery" are replaced or deleted by their owner (uploader) or with galleries.write.
create function app.photo_path_ok(org uuid, p text) returns boolean language sql immutable set search_path = '' as $$
  select p ~ ('^' || org::text || '/[^/]+(/[^/]+)+$') and not exists (select 1 from unnest(string_to_array(p, '/')) part where part in ('.', '..')) $$;

create function app.guard_photo_files() returns trigger language plpgsql as $$
begin
  if coalesce(auth.role(), '') in ('', 'service_role') then
    return new;
  end if;
  if tg_op = 'UPDATE' then
    if new.path is distinct from old.path or new.thumbnail_path is distinct from old.thumbnail_path
       or new.organization_id is distinct from old.organization_id or new.created_by is distinct from old.created_by then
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
create trigger guard_files before insert or update on public.gallery_photos for each row execute function app.guard_photo_files();

drop policy sms_update on storage.objects;
create policy sms_update on storage.objects for update to authenticated
  using (app.can_write_object(bucket_id, name)
         and (bucket_id <> 'gallery' or owner_id = auth.uid()::text or app.can(app.path_uuid(name, 1), 'galleries.write')))
  with check (app.can_write_object(bucket_id, name)
         and (bucket_id <> 'gallery' or owner_id = auth.uid()::text or app.can(app.path_uuid(name, 1), 'galleries.write')));
drop policy sms_delete on storage.objects;
create policy sms_delete on storage.objects for delete to authenticated
  using (app.can_write_object(bucket_id, name)
         and (bucket_id <> 'gallery' or owner_id = auth.uid()::text or app.can(app.path_uuid(name, 1), 'galleries.write')));
