-- Files of an organization: usage per bucket and orphans (objects no row refers to any more, e.g.
-- from aborted uploads). For organization admins; sms-api deletes orphans with the service key.

-- every storage object an organization's rows refer to
create function app.referenced_objects(org uuid) returns table (bucket text, name text)
language sql stable security definer set search_path = '' as $$
  select 'avatars', photo_path from public.persons where organization_id = org and photo_path is not null
  union all
  select 'events', a ->> 'path' from public.events e, jsonb_array_elements(e.attachments) a where e.organization_id = org
  union all
  select 'mail-attachments', a ->> 'path' from public.mails m, jsonb_array_elements(m.attachments) a where m.organization_id = org
  union all
  select 'fundsachen', x.p from public.fundsachen f, jsonb_array_elements(f.media) m,
    lateral (values (m ->> 'path'), (m ->> 'thumbnail_path')) x(p) where f.organization_id = org
  union all
  select 'gallery', x.p from public.gallery_photos g, lateral (values (g.path), (g.thumbnail_path)) x(p) where g.organization_id = org
$$;

create function app.organization_objects(org uuid) returns table (bucket text, name text, size bigint, created_at timestamptz, orphan boolean)
language sql stable security definer set search_path = '' as $$
  select o.bucket_id, o.name, coalesce((o.metadata ->> 'size')::bigint, 0), o.created_at,
         not exists (select 1 from app.referenced_objects(org) r where r.bucket = o.bucket_id and r.name = o.name)
  from storage.objects o
  where o.bucket_id in ('avatars', 'events', 'mail-attachments', 'fundsachen', 'gallery')
    and split_part(o.name, '/', 1) = org::text
$$;

create function public.storage_overview(org uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not app.can(org, 'org.admin') then
    raise exception 'Dafür fehlt dir die Berechtigung.' using errcode = '42501';
  end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'bucket', bucket, 'files', count(*), 'bytes', sum(size),
      'orphans', count(*) filter (where orphan), 'orphan_bytes', coalesce(sum(size) filter (where orphan), 0),
      -- only orphans older than a day are removed (uploads in progress are young orphans)
      'removable', count(*) filter (where orphan and created_at < now() - interval '1 day')) order by bucket)
    from app.organization_objects(org) group by bucket), '[]'::jsonb);
end $$;

revoke execute on function app.referenced_objects(uuid), app.organization_objects(uuid) from anon, authenticated, public;
grant execute on function app.referenced_objects(uuid), app.organization_objects(uuid) to service_role;
revoke execute on function public.storage_overview(uuid) from anon, public;
grant execute on function public.storage_overview(uuid) to authenticated;
