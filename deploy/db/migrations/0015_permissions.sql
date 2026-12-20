-- Permissions per area, each with "read" (see all data of the area) and "write" (change it). Writing
-- includes reading; approving mails includes reading them. Without a permission a member still sees
-- what concerns them (own family, groups they lead) and what all members see (calendar, photos,
-- lost and found, the group list).
--
--   persons        member records, households, logins        persons.read / persons.write
--   health         health data, emergency contacts           health.read / health.write   (was persons.health)
--   bank           bank details                              bank.read / bank.write       (was finance)
--   groups         all group memberships                     groups.read / groups.write
--   events         calendar (all members read it)            events.write
--   registrations  registrations and attendance of events    registrations.read / registrations.write (was part of events.write)
--   awards         Halstücher and their stages               awards.read / awards.write
--   mails          newsletters                               mails.read / mails.write / mails.approve
--   galleries      review and publish photos                 galleries.write
--   fundsachen     lost and found                            fundsachen.write
--   org.admin      organization settings, roles, calendars, fields, mail templates

alter table public.roles drop constraint roles_permissions_check;

update public.roles set permissions = array(
  select distinct x from unnest(permissions) p, lateral unnest(case p
    when 'persons.health' then array['health.read', 'health.write']
    when 'finance' then array['bank.read', 'bank.write']
    when 'events.write' then array['events.write', 'registrations.write']
    else array[p] end) x
  order by 1);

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
    'mails.read', 'mails.write', 'mails.approve',
    'galleries.write',
    'fundsachen.write'
  ]::text[] $$;

alter table public.roles add constraint roles_permissions_check check (permissions <@ app.permission_keys());

-- what a set of granted permissions amounts to: all of them for 'all', reading with writing
create function app.expand_permissions(perms text[]) returns text[] language sql immutable as $$
  select array(
    select distinct p from (
      select unnest(case when 'all' = any (perms) then app.permission_keys() else perms end) as p
      union all
      select replace(x, '.write', '.read') from unnest(perms) x where x like '%.write'
      union all
      select 'mails.read' where 'mails.approve' = any (perms)
    ) granted
    where p <> 'all' and p = any (app.permission_keys())
    order by 1) $$;

create or replace function app.can(org uuid, permission text) returns boolean language sql stable security definer set search_path = '' as $$
  select app.is_platform_admin() or exists (
    select 1 from public.roles r
    where r.organization_id = org and r.key = any (app.my_roles(org))
      and permission = any (app.expand_permissions(r.permissions))) $$;

-- the app gets the effective permissions (expanded), so its checks match the database's
create or replace function public.me() returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'account_id', auth.uid(),
    'platform_admin', app.is_platform_admin(),
    'organizations', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', o.id, 'slug', o.slug, 'name', o.name, 'short_name', o.short_name, 'settings', o.settings,
        'roles', to_jsonb(app.my_roles(o.id)),
        'permissions', to_jsonb(case when app.is_platform_admin() then app.expand_permissions(array['all'])
          else app.expand_permissions(array(
            select distinct unnest(r.permissions) from public.roles r
            where r.organization_id = o.id and r.key = any (app.my_roles(o.id)))) end),
        'led_groups', to_jsonb(array(
          select g.id from public.groups g where g.organization_id = o.id and g.id in (select app.led_group_ids()))))
        order by o.name)
      from public.organizations o where app.is_member(o.id)), '[]'::jsonb),
    'persons', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', p.id, 'organization_id', p.organization_id, 'first_name', p.first_name, 'last_name', p.last_name,
        'nickname', p.nickname, 'photo_path', p.photo_path, 'self', coalesce(p.account_id = auth.uid(), false))
        order by coalesce(p.account_id = auth.uid(), false) desc, p.birthday)
      from public.persons p where p.id in (select app.actable_person_ids())), '[]'::jsonb)) $$;

-- health and bank: own family and leaders as before; everyone else by the area's permission
create or replace function app.can_section(org uuid, person uuid, sec public.field_section) returns boolean
language sql stable security definer set search_path = '' as $$
  select case sec
    when 'general' then app.can_read_person(org, person)
    when 'health' then app.can(org, 'health.read') or app.can_act_for(person) or app.leads_person(person)
    when 'bank' then app.can(org, 'bank.read') or app.can_act_for(person)
  end $$;

drop policy write on public.person_details;
create policy write on public.person_details for all to authenticated
  using (app.can_section(organization_id, person_id, section) and (app.can_act_for(person_id)
         or app.can(organization_id, case section when 'bank' then 'bank.write' else 'health.write' end)))
  with check (app.can_section(organization_id, person_id, section) and (app.can_act_for(person_id)
         or app.can(organization_id, case section when 'bank' then 'bank.write' else 'health.write' end)));

drop policy write on public.emergency_contacts;
create policy write on public.emergency_contacts for all to authenticated
  using (app.can_act_for(person_id) or app.can(organization_id, 'health.write') or app.can(organization_id, 'persons.write'))
  with check (app.can_act_for(person_id) or app.can(organization_id, 'health.write') or app.can(organization_id, 'persons.write'));

drop policy read on public.group_memberships;
create policy read on public.group_memberships for select to authenticated using (
  app.can(organization_id, 'persons.read') or app.can(organization_id, 'groups.read')
  or app.can_act_for(person_id) or group_id in (select app.led_group_ids()));

-- mails: reading is its own permission now (writers and approvers have it)
drop policy read on public.mails;
create policy read on public.mails for select to authenticated using (app.can(organization_id, 'mails.read'));
drop policy read on public.mail_recipient_groups;
create policy read on public.mail_recipient_groups for select to authenticated using (app.can(organization_id, 'mails.read'));
drop policy read on public.mail_templates;
create policy read on public.mail_templates for select to authenticated
  using (app.can(organization_id, 'mails.read') or app.can(organization_id, 'org.admin'));

-- registrations: their own permission (before: whoever edited events); leaders of the event's groups as before
create or replace function app.manages_registrations(org uuid, event uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select app.can(org, 'registrations.write')
      or exists (select 1 from public.event_groups
                 where event_id = event and group_id in (select app.led_group_ids())) $$;

drop policy read on public.registration_submissions;
create policy read on public.registration_submissions for select to authenticated
  using (app.manages_registrations(organization_id, event_id) or app.can(organization_id, 'registrations.read')
         or account_id = auth.uid());

drop policy read on public.event_registrations;
create policy read on public.event_registrations for select to authenticated
  using (app.manages_registrations(organization_id, event_id) or app.can(organization_id, 'registrations.read')
         or app.own_submission(submission_id) or (person_id is not null and app.can_act_for(person_id)));

grant execute on function app.expand_permissions(text[]) to anon, authenticated, service_role;
