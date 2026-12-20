-- An event of a group already reaches all its subgroups (app.my_audience_groups, app.group_subtree), so naming a subgroup next
-- to its parent group is redundant (issue #182). The database keeps only the topmost groups of an event: a subgroup of a group
-- that is already there is not added, adding a group drops its subgroups, and moving a group in the tree tidies up again.

-- the groups above a group (not the group itself)
create function app.group_ancestors(child uuid) returns setof uuid language sql stable security definer set search_path = '' as $$
  with recursive up as (
    select parent_id as id from public.groups where id = child and parent_id is not null
    union select g.parent_id from public.groups g join up on g.id = up.id where g.parent_id is not null)
  select id from up $$;

-- drops the event groups whose parent (or grandparent ...) group is in the same event
create function app.prune_event_groups(org uuid) returns void language sql security definer set search_path = '' as $$
  delete from public.event_groups eg
  where eg.organization_id = org
    and exists (select 1 from public.event_groups other
                where other.event_id = eg.event_id and other.group_id in (select app.group_ancestors(eg.group_id))) $$;

create function app.event_group_skip_redundant() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if exists (select 1 from public.event_groups where event_id = new.event_id and group_id in (select app.group_ancestors(new.group_id))) then
    return null;
  end if;
  return new;
end $$;

create function app.event_group_drop_subgroups() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  delete from public.event_groups
  where event_id = new.event_id and group_id <> new.group_id and group_id in (select app.group_subtree(new.group_id));
  return null;
end $$;

create function app.groups_moved() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  perform app.prune_event_groups(new.organization_id);
  return null;
end $$;

create trigger skip_redundant before insert on public.event_groups for each row execute function app.event_group_skip_redundant();
create trigger drop_subgroups after insert on public.event_groups for each row execute function app.event_group_drop_subgroups();
create trigger prune_event_groups after update of parent_id on public.groups
  for each row when (old.parent_id is distinct from new.parent_id) execute function app.groups_moved();

select set_config('app.skip_activity', 'on', true);
select app.prune_event_groups(id) from public.organizations;
select set_config('app.skip_activity', '', true);
