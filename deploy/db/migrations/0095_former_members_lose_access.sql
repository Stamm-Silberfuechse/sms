-- Ehemalige verlieren den Zugriff (#247): Ein Login, dessen Person „Ehemalig“ ist und deren Austritt länger zurückliegt
-- als die Karenzzeit (Einstellung privacy.former_access_months, Standard 3), gilt nicht mehr als Mitglied.
-- Die Datenauskunft nutzt die Konto-ID direkt und bleibt möglich.
create or replace function app.my_person_ids() returns setof uuid language sql stable security definer set search_path = '' as $$
  select p.id from public.persons p
  where p.account_id = auth.uid() and not app.is_blocked(p.organization_id)
    and not (p.status = 'former' and p.member_until is not null
             and p.member_until < current_date - make_interval(months => app.privacy_months(p.organization_id, 'former_access_months', 3))) $$;
