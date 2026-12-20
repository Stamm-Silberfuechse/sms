-- Migration 0059: the organization chart (#195). The groups come from the group tree and the leaders from the
-- group memberships (automatic); offices without a group (Stammesführung, Kassenwart ...) are kept by hand here.
-- Everyone in the organization may see the chart (org_chart()), who may edit groups (groups.write) maintains the offices.
create table public.org_positions (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations on delete cascade,
  group_id uuid,                       -- the group the office belongs to; none: the top of the chart (the organization)
  person_id uuid not null,
  title text not null check (length(trim(title)) > 0),
  sort integer not null default 0,
  created_at timestamptz not null default now(),
  created_by uuid default auth.uid(),
  updated_at timestamptz,
  updated_by uuid,
  unique (organization_id, id),
  foreign key (organization_id, group_id) references public.groups (organization_id, id) on delete cascade,
  foreign key (organization_id, person_id) references public.persons (organization_id, id) on delete cascade
);
create index org_positions_org on public.org_positions (organization_id, sort, created_at);
create trigger touch before update on public.org_positions for each row execute function app.touch();
create trigger zz_activity after insert or update or delete on public.org_positions for each row execute function app.log_activity();

alter table public.org_positions enable row level security;
create policy read on public.org_positions for select to authenticated using (app.is_member(organization_id));
create policy write on public.org_positions for all to authenticated
  using (app.can(organization_id, 'groups.write')) with check (app.can(organization_id, 'groups.write'));

-- offices and group leaders with their names, for every member of the organization (also those who may not read persons)
create function public.org_chart(org uuid) returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not app.is_member(org) then
    raise exception 'Dafür fehlt dir die Berechtigung.' using errcode = '42501';
  end if;
  return jsonb_build_object(
    'positions', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', o.id, 'title', o.title, 'group_id', o.group_id, 'person_id', p.id, 'first_name', p.first_name,
        'last_name', p.last_name, 'nickname', p.nickname, 'photo_path', p.photo_path) order by o.sort, o.created_at)
      from public.org_positions o join public.persons p on p.id = o.person_id and p.organization_id = o.organization_id
      where o.organization_id = org), '[]'::jsonb),
    'leaders', coalesce((
      select jsonb_agg(jsonb_build_object(
        'group_id', m.group_id, 'person_id', p.id, 'first_name', p.first_name, 'last_name', p.last_name,
        'nickname', p.nickname, 'photo_path', p.photo_path) order by p.last_name, p.first_name)
      from public.group_memberships m join public.persons p on p.id = m.person_id and p.organization_id = m.organization_id
      where m.organization_id = org and m.function = 'leader' and p.status <> 'former'), '[]'::jsonb));
end $$;
revoke execute on function public.org_chart(uuid) from anon, public;
grant execute on function public.org_chart(uuid) to authenticated;

alter publication supabase_realtime add table public.org_positions;
