-- me() also lists, per organization, the groups the login leads (including subgroups), so the app
-- can show group leaders their members without a role.

create or replace function public.me() returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'account_id', auth.uid(),
    'platform_admin', app.is_platform_admin(),
    'organizations', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', o.id, 'slug', o.slug, 'name', o.name, 'short_name', o.short_name, 'settings', o.settings,
        'roles', to_jsonb(app.my_roles(o.id)),
        'permissions', to_jsonb(array(
          select distinct unnest(case when 'all' = any (r.permissions) then app.permission_keys() else r.permissions end)
          from public.roles r where r.organization_id = o.id
            and (r.key = any (app.my_roles(o.id)) or app.is_platform_admin()) order by 1)),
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
