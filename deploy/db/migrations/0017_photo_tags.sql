-- People on photos. Roles with faces.write tag who is on a photo (with a box drawn around the face, or
-- without one), mark someone as unknown (blocks publishing) or as not recognizable (doesn't), and
-- finish a photo ("alle Personen markiert"). Whether a photo may be public follows from that and the
-- members' photo consent, automatically (faces_status is derived, nobody sets it by hand any more):
--
--   someone unknown, or tagged without consent         -> unconsented (never public)
--   an automatic suggestion not confirmed yet          -> unchecked
--   not finished                                       -> unchecked
--   finished, everyone tagged has consent              -> consented
--   finished, nobody on it                             -> none
--
-- A change of consent updates all photos of that person at once. Face recognition (planned, see
-- docs/media-and-faces.md) will add faces with source 'auto' and confirmed = false.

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
    'fundsachen.write'
  ]::text[] $$;

-- ---------------------------------------------------------------------------------------------
-- Faces: identity, optional box, confirmation
-- ---------------------------------------------------------------------------------------------
alter table public.photo_faces
  alter column box drop not null,
  add column identity text not null default 'person' check (identity in ('person', 'unknown', 'unrecognizable')),
  add column confirmed boolean not null default true,
  add column created_by uuid default auth.uid(),
  add column updated_at timestamptz,
  add column updated_by uuid;
update public.photo_faces set identity = case when person_id is null then 'unknown' else 'person' end;
alter table public.photo_faces add constraint photo_faces_identity check ((identity = 'person') = (person_id is not null));
create unique index photo_faces_person_once on public.photo_faces (photo_id, person_id) where person_id is not null;
create trigger touch before update on public.photo_faces for each row execute function app.touch();

-- a deleted person leaves an unknown face behind (it still blocks publishing)
create function app.face_without_person() returns trigger language plpgsql as $$
begin
  if new.person_id is null and new.identity = 'person' then
    new.identity := 'unknown';
  end if;
  return new;
end $$;
create trigger face_without_person before update on public.photo_faces
  for each row execute function app.face_without_person();

-- ---------------------------------------------------------------------------------------------
-- Photos: finished tagging, derived status
-- ---------------------------------------------------------------------------------------------
alter table public.gallery_photos
  add column faces_checked boolean not null default false,
  add column faces_checked_by uuid,
  add column faces_checked_at timestamptz;

-- what was decided by hand before stays decided; a photo marked "unconsented" without any tag keeps
-- blocking through an unknown face
update public.gallery_photos set faces_checked = true, faces_checked_by = reviewed_by, faces_checked_at = reviewed_at
where faces_status <> 'unchecked';
insert into public.photo_faces (organization_id, photo_id, identity, source, created_by)
select p.organization_id, p.id, 'unknown', 'manual', p.reviewed_by from public.gallery_photos p
where p.faces_status = 'unconsented' and not exists (select 1 from public.photo_faces f where f.photo_id = p.id);

create function app.faces_status_of(photo uuid, checked boolean) returns public.photo_faces_status
language sql stable security definer set search_path = '' as $$
  select case
    when exists (select 1 from public.photo_faces f left join public.persons p on p.id = f.person_id
                 where f.photo_id = photo and f.confirmed
                   and (f.identity = 'unknown' or (f.identity = 'person' and not p.photo_consent)))
      then 'unconsented'
    when not checked or exists (select 1 from public.photo_faces f where f.photo_id = photo and not f.confirmed)
      then 'unchecked'
    when exists (select 1 from public.photo_faces f where f.photo_id = photo and f.identity = 'person')
      then 'consented'
    else 'none'
  end::public.photo_faces_status $$;

-- the status is always derived (whatever an update sends)
create function app.derive_faces_status() returns trigger language plpgsql as $$
begin
  new.faces_status := app.faces_status_of(new.id, new.faces_checked);
  return new;
end $$;
create trigger derive_faces_status before insert or update on public.gallery_photos
  for each row execute function app.derive_faces_status();

-- the review stays with gallery managers; the derived status is no longer theirs to set
create or replace function app.guard_photo_review() returns trigger language plpgsql as $$
begin
  if coalesce(auth.role(), '') in ('', 'service_role') or app.can(new.organization_id, 'galleries.write') then
    if new.review is distinct from old.review then
      new.reviewed_by := auth.uid();
      new.reviewed_at := now();
    end if;
    return new;
  end if;
  if new.review is distinct from old.review then
    raise exception 'Fotos freigeben dürfen nur Galerie-Verantwortliche' using errcode = '42501';
  end if;
  if new.faces_checked is distinct from old.faces_checked and not app.can(new.organization_id, 'faces.write') then
    raise exception 'Personen markieren dürfen nur die dafür vorgesehenen Rollen' using errcode = '42501';
  end if;
  return new;
end $$;

-- recompute photos after their faces or a person's consent changed (security definer: taggers may
-- not update photos themselves)
create function app.refresh_faces_status(photos uuid[]) returns void language sql security definer set search_path = '' as $$
  update public.gallery_photos set faces_status = app.faces_status_of(id, faces_checked)
  where id = any (photos) and faces_status is distinct from app.faces_status_of(id, faces_checked) $$;

create function app.after_face_change() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  perform app.refresh_faces_status(array_remove(array[
    case when tg_op <> 'INSERT' then old.photo_id end,
    case when tg_op <> 'DELETE' then new.photo_id end], null));
  return null;
end $$;
create trigger refresh_status after insert or update or delete on public.photo_faces
  for each row execute function app.after_face_change();

create function app.after_consent_change() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  perform app.refresh_faces_status(array(select photo_id from public.photo_faces where person_id = new.id));
  return null;
end $$;
create trigger refresh_photos after update of photo_consent on public.persons
  for each row when (new.photo_consent is distinct from old.photo_consent) execute function app.after_consent_change();

-- finishing a photo (or opening it again): taggers, not only gallery managers
create function public.set_faces_checked(photos uuid[], checked boolean) returns integer
language plpgsql security definer set search_path = '' as $$
declare
  n integer;
begin
  if exists (select 1 from public.gallery_photos p where p.id = any (photos)
             and not (app.can(p.organization_id, 'faces.write') or app.can(p.organization_id, 'galleries.write'))) then
    raise exception 'Personen markieren dürfen nur die dafür vorgesehenen Rollen' using errcode = '42501';
  end if;
  update public.gallery_photos set faces_checked = checked,
    faces_checked_by = case when checked then auth.uid() end, faces_checked_at = case when checked then now() end
  where id = any (photos);
  get diagnostics n = row_count;
  return n;
end $$;
revoke execute on function public.set_faces_checked(uuid[], boolean) from anon, public;
grant execute on function public.set_faces_checked(uuid[], boolean) to authenticated;

-- public: published, approved, and the derived status allows it (and, to be safe, again: nobody
-- unknown or without consent on it)
create or replace function app.photo_is_public(p public.gallery_photos) returns boolean language sql stable security definer set search_path = '' as $$
  select p.review = 'approved' and p.faces_status in ('none', 'consented')
     and not exists (select 1 from public.photo_faces f left join public.persons pe on pe.id = f.person_id
                     where f.photo_id = p.id and (f.identity = 'unknown' or not f.confirmed
                                                  or (f.identity = 'person' and not pe.photo_consent)))
     and exists (select 1 from public.galleries g where g.id = p.gallery_id and g.published) $$;

-- everything as it is now
update public.gallery_photos set faces_status = app.faces_status_of(id, faces_checked);

-- ---------------------------------------------------------------------------------------------
-- Access: taggers and gallery managers see the tags; families see where their own are tagged
-- ---------------------------------------------------------------------------------------------
drop policy read on public.photo_faces;
drop policy write on public.photo_faces;
create policy read on public.photo_faces for select to authenticated
  using (app.can(organization_id, 'faces.read') or app.can(organization_id, 'galleries.write')
         or (person_id is not null and app.can_act_for(person_id)));
create policy write on public.photo_faces for all to authenticated
  using (app.can(organization_id, 'faces.write')) with check (app.can(organization_id, 'faces.write'));

-- the people one may tag need their consent visible: it's part of the member record, so taggers
-- without persons.read see the persons of the organization, with name, photo and consent only
create function public.taggable_persons(org uuid) returns table (
  id uuid, first_name text, last_name text, nickname text, photo_path text, photo_consent boolean, status public.person_status)
language sql stable security definer set search_path = '' as $$
  select p.id, p.first_name, p.last_name, p.nickname, p.photo_path, p.photo_consent, p.status
  from public.persons p
  where p.organization_id = org and (app.can(org, 'faces.write') or app.can(org, 'faces.read'))
  order by p.last_name, p.first_name $$;
revoke execute on function public.taggable_persons(uuid) from anon, public;
grant execute on function public.taggable_persons(uuid) to authenticated;

alter publication supabase_realtime add table public.photo_faces;

revoke execute on function app.refresh_faces_status(uuid[]) from anon, authenticated, public;
