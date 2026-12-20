-- Names of logins, for "uploaded by" on photos: only for accounts that belong to a person in an organization
-- the caller is a member of.
create function public.account_names(ids uuid[]) returns table (id uuid, name text)
language sql stable security definer set search_path = '' as $$
  select a.id, coalesce(nullif(a.name, ''), nullif(a.email, ''), '–')
  from public.accounts a
  where a.id = any (ids)
    and exists (select 1 from public.persons p where p.account_id = a.id and app.is_member(p.organization_id)) $$;
revoke execute on function public.account_names(uuid[]) from anon, public;
grant execute on function public.account_names(uuid[]) to authenticated;
