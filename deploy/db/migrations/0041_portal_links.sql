-- Links on the start page (issue #26): the administration (org.admin) keeps a list of outgoing links; each is shown to the members of
-- chosen groups (and their subgroups, and their families). A link without a group is visible to the administration only, so a
-- forgotten selection never leaks.

create table public.portal_links (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations on delete cascade,
  title text not null check (length(trim(title)) > 0),
  url text not null check (url ~* '^https://[^ ]+$'),
  sort integer not null default 0,
  created_at timestamptz not null default now(),
  created_by uuid default auth.uid(),
  updated_at timestamptz not null default now(),
  updated_by uuid,
  unique (organization_id, id)
);
create index portal_links_org on public.portal_links (organization_id, sort);

create table public.portal_link_groups (
  organization_id uuid not null,
  link_id uuid not null,
  group_id uuid not null,
  primary key (link_id, group_id),
  foreign key (organization_id, link_id) references public.portal_links (organization_id, id) on delete cascade,
  foreign key (organization_id, group_id) references public.groups (organization_id, id) on delete cascade
);

create trigger touch before update on public.portal_links for each row execute function app.touch();
create trigger zz_activity after insert or update or delete on public.portal_links for each row execute function app.log_activity();
create trigger zz_activity after insert or update or delete on public.portal_link_groups for each row execute function app.log_activity();

-- may this login see the link: a member (or a family member) of one of its groups or their subgroups
create function app.can_see_portal_link(link uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.portal_links l
    where l.id = link and app.is_member(l.organization_id) and (
      app.can(l.organization_id, 'org.admin')
      or exists (
        select 1 from public.portal_link_groups lg
        join public.group_memberships m on m.group_id in (select app.group_subtree(lg.group_id))
        where lg.link_id = l.id and app.can_act_for(m.person_id)))) $$;
grant execute on function app.can_see_portal_link(uuid) to authenticated, service_role;

alter table public.portal_links enable row level security;
alter table public.portal_link_groups enable row level security;
create policy read on public.portal_links for select to authenticated using (app.can_see_portal_link(id));
create policy write on public.portal_links for all to authenticated
  using (app.can(organization_id, 'org.admin')) with check (app.can(organization_id, 'org.admin'));
create policy read on public.portal_link_groups for select to authenticated using (app.can_see_portal_link(link_id));
create policy write on public.portal_link_groups for all to authenticated
  using (app.can(organization_id, 'org.admin')) with check (app.can(organization_id, 'org.admin'));
