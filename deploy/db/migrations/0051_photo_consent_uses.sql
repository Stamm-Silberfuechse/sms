-- Fotoerlaubnis nach Verwendung (issue #142): Website, Social Media, Print. Bisher gab es nur "Fotoerlaubnis" (= veröffentlichte Fotos
-- auf der Website und in öffentlichen Galerien); das bleibt die Einwilligung für die Website (`photo_consent`, damit alles, was sie prüft,
-- unverändert funktioniert). Dazu kommen Social Media und Print. Bestehende "Ja" gelten für alle drei (so war die Erlaubnis gedacht).
alter table public.persons
  add column photo_consent_social boolean not null default false,
  add column photo_consent_social_at timestamptz,
  add column photo_consent_print boolean not null default false,
  add column photo_consent_print_at timestamptz;

update public.persons
  set photo_consent_social = true, photo_consent_social_at = photo_consent_at,
      photo_consent_print = true, photo_consent_print_at = photo_consent_at
  where photo_consent;

comment on column public.persons.photo_consent is 'Fotoerlaubnis für die Website und öffentliche Galerien';
comment on column public.persons.photo_consent_social is 'Fotoerlaubnis für Social Media';
comment on column public.persons.photo_consent_print is 'Fotoerlaubnis für Print (Flyer, Zeitung, Broschüren)';

create function app.track_photo_consent_uses() returns trigger language plpgsql as $$
begin
  if new.photo_consent_social is distinct from old.photo_consent_social then
    new.photo_consent_social_at := case when new.photo_consent_social then now() end;
  end if;
  if new.photo_consent_print is distinct from old.photo_consent_print then
    new.photo_consent_print_at := case when new.photo_consent_print then now() end;
  end if;
  return new;
end $$;
create trigger track_photo_consent_uses before update of photo_consent_social, photo_consent_print on public.persons
  for each row execute function app.track_photo_consent_uses();

-- the taggers see the consents of those they may tag
drop function public.taggable_persons(uuid);
create function public.taggable_persons(org uuid) returns table (
  id uuid, first_name text, last_name text, nickname text, photo_path text, photo_consent boolean, status public.person_status,
  photo_consent_social boolean, photo_consent_print boolean)
language sql stable security definer set search_path = '' as $$
  select p.id, p.first_name, p.last_name, p.nickname, p.photo_path, p.photo_consent, p.status, p.photo_consent_social, p.photo_consent_print
  from public.persons p
  where p.organization_id = org and (app.can(org, 'faces.write') or app.can(org, 'faces.read'))
  order by p.last_name, p.first_name $$;
revoke execute on function public.taggable_persons(uuid) from anon, public;
grant execute on function public.taggable_persons(uuid) to authenticated;
