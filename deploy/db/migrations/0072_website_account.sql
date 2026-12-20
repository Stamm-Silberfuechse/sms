-- Mein Konto → Auf der Website (issue #276): for each person the login acts for (itself, its children), where the website would show
-- the person and what was chosen. Consent and name form are written straight into person_website (its policies allow only those).
create function public.my_website_entries(org uuid) returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'person_id', p.id, 'first_name', p.first_name, 'last_name', p.last_name, 'nickname', coalesce(p.nickname, ''),
    'consent', coalesce(w.consent, false), 'name_format', coalesce(w.name_format, 'first'), 'places', x.places)
    order by coalesce(p.account_id = auth.uid(), false) desc, p.first_name), '[]'::jsonb)
  from public.persons p
  left join public.person_website w on w.person_id = p.id
  cross join lateral (
    select coalesce(jsonb_agg(place order by place), '[]'::jsonb) as places from (
      select o.title || coalesce(' · ' || g.name, '') as place
      from public.org_positions o left join public.groups g on g.id = o.group_id
      left join public.group_website gw on gw.group_id = o.group_id
      where o.person_id = p.id and (o.group_id is null or gw.visible)
      union
      select case m.function when 'leader' then 'Leitung · ' else 'Mitglied · ' end || g.name
      from public.group_memberships m join public.groups g on g.id = m.group_id
      join public.group_website gw on gw.group_id = g.id and gw.visible
      where m.person_id = p.id and (m.function = 'leader' and p.status <> 'former' or m.function = 'member' and gw.show_members)) places
  ) x
  where p.organization_id = org and p.id in (select app.actable_person_ids())
    and (jsonb_array_length(x.places) > 0 or coalesce(w.consent, false)) $$;
revoke execute on function public.my_website_entries(uuid) from anon, public;
grant execute on function public.my_website_entries(uuid) to authenticated;
