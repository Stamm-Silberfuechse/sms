-- Awards in general (issue #107): besides the Halstuch an organization can hand out other awards, e.g. a pin in bronze, silver and gold for
-- 5, 10 and 20 years in the music club. A track has a kind (how it is drawn), a stage may say after how many years it is given (shown only).
-- Existing tracks stay Halstücher; nothing else changes for the scouts.

alter table public.award_tracks add column kind text not null default 'halstuch' check (kind in ('halstuch', 'nadel'));
alter table public.award_stages add column years smallint check (years between 1 and 100);

-- the configuration may carry kind and years; tracks and stages added in the app stay when the configuration is applied again
-- (like the colors) - before, applying the configuration deleted everything it did not list
create or replace function app.apply_awards(org uuid, tracks jsonb) returns void language plpgsql set search_path = '' as $$
begin
  insert into public.award_tracks (organization_id, key, name, color, kind, sort)
  select org, t ->> 'key', t ->> 'name', coalesce(t ->> 'color', 'grey'), coalesce(t ->> 'kind', 'halstuch'), ord::integer
  from jsonb_array_elements(tracks) with ordinality as x(t, ord)
  on conflict (organization_id, key) do update set name = excluded.name, color = excluded.color, kind = excluded.kind, sort = excluded.sort;

  insert into public.award_stages (organization_id, key, track, name, badge_color, years, sort)
  select org, s ->> 'key', t ->> 'key', s ->> 'name', coalesce(s ->> 'badge', 'grey'), (s ->> 'years')::smallint, (tord * 100 + sord)::integer
  from jsonb_array_elements(tracks) with ordinality as x(t, tord),
       jsonb_array_elements(coalesce(t -> 'stages', '[]')) with ordinality as y(s, sord)
  on conflict (organization_id, key) do update set track = excluded.track, name = excluded.name,
    badge_color = excluded.badge_color, years = excluded.years, sort = excluded.sort;
end $$;

-- metal colors for pins
do $$
declare
  seed jsonb := '[
    {"key": "bronze", "name": "Bronze", "light": "#A0612B", "dark": "#CD7F32"},
    {"key": "silver", "name": "Silber", "light": "#9E9E9E", "dark": "#C0C0C0"},
    {"key": "gold", "name": "Gold", "light": "#D4A017", "dark": "#FFD54F"}
  ]';
  o record;
begin
  for o in select id from public.organizations loop
    insert into public.organization_colors (organization_id, key, name, light, dark, sort)
    select o.id, c ->> 'key', c ->> 'name', c ->> 'light', c ->> 'dark',
           (select coalesce(max(sort), 0) from public.organization_colors where organization_id = o.id) + ord::integer
    from jsonb_array_elements(seed) with ordinality as t(c, ord)
    on conflict (organization_id, key) do nothing;
  end loop;
end $$;
