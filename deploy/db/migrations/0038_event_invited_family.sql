-- Registration for signed-in families (issue #19): which of the persons the login acts for are invited to an event, i.e. member of
-- one of the event's groups or of a subgroup of it, and not registered yet. An event without groups invites nobody by itself.
create function public.event_invited_family(event uuid) returns setof uuid
language sql stable security definer set search_path = '' as $$
  with recursive invited(id) as (
    select eg.group_id from public.event_groups eg where eg.event_id = event
    union
    select g.id from public.groups g join invited i on g.parent_id = i.id
  )
  select p.id
  from public.persons p
  where p.id in (select app.actable_person_ids())
    and exists (select 1 from public.group_memberships m where m.person_id = p.id and m.group_id in (select id from invited))
    and not exists (select 1 from public.event_registrations r
                    where r.event_id = event and r.person_id = p.id and r.status <> 'cancelled')
  order by p.birthday nulls last, p.first_name $$;

revoke execute on function public.event_invited_family(uuid) from anon, public;
grant execute on function public.event_invited_family(uuid) to authenticated;
