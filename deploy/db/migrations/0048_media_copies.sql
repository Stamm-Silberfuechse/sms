-- Files overview (issue #123): the smaller copies of images (-sm, -md, -thumb) are counted apart from the files they belong to.

create or replace function public.storage_overview(org uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not app.can(org, 'org.admin') then
    raise exception 'Dafür fehlt dir die Berechtigung.' using errcode = '42501';
  end if;
  return coalesce((
    select jsonb_agg(to_jsonb(b) order by b.bucket)
    from (
      select bucket, count(*) filter (where not copy) as files, coalesce(sum(size) filter (where not copy), 0) as bytes,
             count(*) filter (where copy) as copies, coalesce(sum(size) filter (where copy), 0) as copy_bytes,
             count(*) filter (where orphan) as orphans, coalesce(sum(size) filter (where orphan), 0) as orphan_bytes,
             -- only orphans older than a day are removed (uploads in progress are young orphans)
             count(*) filter (where orphan and created_at < now() - interval '1 day') as removable
      from (select o.*, o.name ~ '-(sm|md|thumb)\.jpg$' as copy from app.organization_objects(org) o) o group by bucket
    ) b), '[]'::jsonb);
end $$;

drop function public.media_buckets(uuid);
create function public.media_buckets(org uuid)
returns table (bucket text, files integer, bytes bigint, copies integer, copy_bytes bigint, orphans integer)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not app.can(org, 'media.read') then
    raise exception 'Dafür fehlt dir die Berechtigung.' using errcode = '42501';
  end if;
  return query
  select o.bucket, (count(*) filter (where not o.copy))::integer, coalesce(sum(o.size) filter (where not o.copy), 0)::bigint,
         (count(*) filter (where o.copy))::integer, coalesce(sum(o.size) filter (where o.copy), 0)::bigint,
         (count(*) filter (where o.orphan))::integer
  from (select x.*, x.name ~ '-(sm|md|thumb)\.jpg$' as copy from app.organization_objects(org) x) o group by o.bucket order by o.bucket;
end $$;
revoke execute on function public.media_buckets(uuid) from anon, public;
grant execute on function public.media_buckets(uuid) to authenticated;
