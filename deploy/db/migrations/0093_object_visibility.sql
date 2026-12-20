-- Dateien folgen der Sichtbarkeit ihres Termins bzw. ihrer Galerie (#246): bisher durfte jedes Mitglied jede Datei der Buckets events und gallery
-- lesen, auch von Terminen, die es nicht sehen darf (interne Kalender, Zielgruppen). Die Funktion läuft jetzt als aufrufender Nutzer (invoker),
-- damit die Zeilenrechte von events und galleries gelten; alles andere ruft wie bisher die geschlossenen Hilfsfunktionen auf.
--   events/<org>/<event>/<datei>        → der Termin muss sichtbar sein (oder events.write)
--   gallery/<org>/<galerie>/<foto>(-thumb|-md).jpg → die Galerie muss sichtbar sein (oder Foto-Upload-Recht)
create or replace function app.can_read_object(bucket text, path text) returns boolean language sql stable set search_path = '' as $$
  select case bucket
    when 'avatars' then case when split_part(path, '/', 2) = 'groups' then app.is_member(app.path_uuid(path, 1))
                             else app.can_read_person(app.path_uuid(path, 1), app.path_uuid(path, 2)) end
    when 'events' then app.is_member(app.path_uuid(path, 1)) and (
      app.can(app.path_uuid(path, 1), 'events.write')
      or exists (select 1 from public.events e where e.id = app.path_uuid(path, 2) and e.organization_id = app.path_uuid(path, 1)))
    when 'fundsachen' then app.is_member(app.path_uuid(path, 1))
    when 'gallery' then app.is_member(app.path_uuid(path, 1)) and (
      app.can_upload_photos(app.path_uuid(path, 1))
      or exists (select 1 from public.galleries g where g.id = app.path_uuid(path, 2) and g.organization_id = app.path_uuid(path, 1)))
    when 'mail-attachments' then app.can(app.path_uuid(path, 1), 'mails.write') or app.can(app.path_uuid(path, 1), 'mails.approve')
    else false end
  and app.path_uuid(path, 1) is not null $$;
grant execute on function app.can_read_object(text, text) to authenticated, service_role;
