-- The calendars themselves follow the same rule as their events: a restricted calendar isn't even listed
-- for logins that can't see it.
drop policy read on public.calendars;
create policy read on public.calendars for select to authenticated
  using (app.is_member(organization_id) and app.can_see_calendar(id));
