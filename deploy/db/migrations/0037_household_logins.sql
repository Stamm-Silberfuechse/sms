-- A login can belong to a household instead of a member (issue #17): it then acts for the household's children, like a
-- guardian does, without being a person itself (e.g. a parent who is not in the member records). A household may have several
-- logins, a login several households. Written by sms-api (service role) only; Administration and Stammesführung manage it in
-- Verwaltung → Zugänge.

create table public.household_logins (
  organization_id uuid not null,
  household_id uuid not null,
  account_id uuid not null references public.accounts on delete cascade,
  created_at timestamptz not null default now(),
  created_by uuid,
  primary key (household_id, account_id),
  foreign key (organization_id, household_id) references public.households (organization_id, id) on delete cascade
);
create index household_logins_account on public.household_logins (account_id);
alter table public.household_logins enable row level security;
-- no write policies: sms-api writes. Read: those who manage logins, and the login itself
create policy read on public.household_logins for select to authenticated
  using (account_id = auth.uid() or app.can(organization_id, 'persons.write') or app.can(organization_id, 'org.admin'));

-- persons the current login may act for: itself, the children of households it guards, and the children of households its login is
-- linked to (not while it is blocked)
create or replace function app.actable_person_ids() returns setof uuid language sql stable security definer set search_path = '' as $$
  select app.my_person_ids()
  union
  select c.person_id from public.household_members g
  join public.household_members c on c.household_id = g.household_id and c.role = 'child'
  where g.role = 'guardian' and g.person_id in (select app.my_person_ids())
  union
  select c.person_id from public.household_logins l
  join public.household_members c on c.household_id = l.household_id and c.role = 'child'
  where l.account_id = auth.uid() and not app.is_blocked(l.organization_id) $$;

-- the app also learns which households the login is linked to ("Mein Konto")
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
      from public.persons p where p.id in (select app.actable_person_ids())), '[]'::jsonb),
    'households', coalesce((
      select jsonb_agg(jsonb_build_object('id', h.id, 'organization_id', h.organization_id, 'name', h.name) order by h.name)
      from public.household_logins l join public.households h on h.id = l.household_id
      where l.account_id = auth.uid() and not app.is_blocked(l.organization_id)), '[]'::jsonb)) $$;

create trigger zz_activity after insert or update or delete on public.household_logins
  for each row execute function app.log_activity();
