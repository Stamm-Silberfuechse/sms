-- A group leader only takes in people they may already see (#253, audit finding SMS-SEC-026). The "write" rule of group_memberships
-- checked the group only, not the person: a leader could write any person id into their group and then read that person's health
-- sheet and emergency contacts. Now a leader may only write rows for people they can read (members of their own groups, their
-- family); whoever has groups.write can still assign everybody.
drop policy "write" on public.group_memberships;
create policy "write" on public.group_memberships for all to authenticated
  using (app.can(organization_id, 'groups.write')
         or (group_id in (select app.led_group_ids()) and app.can_read_person(organization_id, person_id)))
  with check (app.can(organization_id, 'groups.write')
         or (group_id in (select app.led_group_ids()) and app.can_read_person(organization_id, person_id)));
