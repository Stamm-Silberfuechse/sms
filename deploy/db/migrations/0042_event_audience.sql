-- Who sees an event (issue #27): an event with groups is visible to the members of these groups and their subgroups, to their
-- families, to the leaders and to those who are registered (and their families); everyone with events.write or org.admin sees all of
-- them. An event without groups is meant for the whole Stamm and stays visible to everybody (on top of the calendar's own visibility).

-- the groups whose events this login is in the audience of: the groups of its (and its family's) memberships and all their parent
-- groups (an event of the Trupp reaches the members of its Sippen), plus the groups it leads with their subgroups. Computed once
-- per query (the policy passes it as an uncorrelated sub-select), not per event.
create function app.my_audience_groups() returns uuid[] language sql stable security definer set search_path = '' as $$
  with recursive up as (
    select m.group_id as id from public.group_memberships m where m.person_id in (select app.actable_person_ids())
    union
    select g.parent_id from public.groups g join up on g.id = up.id where g.parent_id is not null)
  select coalesce(array_agg(id), '{}') from (select id from up union select app.led_group_ids()) x $$;
grant execute on function app.my_audience_groups() to authenticated, service_role;

create function app.event_in_audience(ev uuid, org uuid, audience uuid[]) returns boolean language sql stable security definer set search_path = '' as $$
  select not exists (select 1 from public.event_groups where event_id = ev)
    or exists (select 1 from public.event_groups where event_id = ev and group_id = any (audience))
    or app.can(org, 'events.write') or app.can(org, 'org.admin')
    or exists (
      select 1 from public.event_registrations r
      where r.event_id = ev and r.status = 'registered' and r.person_id is not null and app.can_act_for(r.person_id)) $$;
grant execute on function app.event_in_audience(uuid, uuid, uuid[]) to authenticated, service_role;

drop policy read on public.events;
create policy read on public.events for select to authenticated
  using (app.is_member(organization_id) and app.can_see_calendar(calendar_id)
         and app.event_in_audience(id, organization_id, (select app.my_audience_groups())));

-- the groups of an event are as visible as the event itself
drop policy read on public.event_groups;
create policy read on public.event_groups for select to authenticated
  using (app.is_member(organization_id) and exists (select 1 from public.events e where e.id = event_id));
