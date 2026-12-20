-- Lists are saved column configurations of the member table (issue #16): which columns are visible and in which order,
-- always for the members. No sources (groups, event participants), no filters, no templates per role.

delete from public.member_lists where kind = 'template';
update public.roles set permissions = array_remove(permissions, 'lists.templates') where 'lists.templates' = any (permissions);

create or replace function app.permission_keys() returns text[] language sql immutable as $$
  select array[
    'all', 'org.admin',
    'persons.read', 'persons.write',
    'health.read', 'health.write',
    'bank.read', 'bank.write',
    'groups.read', 'groups.write',
    'events.write',
    'registrations.read', 'registrations.write',
    'attendance.read',
    'awards.read', 'awards.write',
    'faces.read', 'faces.write',
    'mails.read', 'mails.write', 'mails.approve',
    'galleries.write',
    'fundsachen.write',
    'feed.write',
    'media.read',
    'log.read',
    'fees.read', 'fees.write',
    'lists.write'
  ]::text[] $$;

drop policy read on public.member_lists;
drop policy write on public.member_lists;
alter table public.member_lists
  drop column kind, drop column description, drop column filters, drop column source, drop column sort;
comment on column public.member_lists.columns is '["first_name", "health.allergies", ...] in the order they are shown';
comment on column public.member_lists.shared is 'visible to everyone who may use lists';

create policy read on public.member_lists for select to authenticated
  using (app.can_use_lists(organization_id) and (created_by = auth.uid() or shared));
create policy write on public.member_lists for all to authenticated
  using (app.can_use_lists(organization_id) and (created_by = auth.uid() or app.can(organization_id, 'org.admin')))
  with check (app.can_use_lists(organization_id) and (created_by = auth.uid() or app.can(organization_id, 'org.admin')));
