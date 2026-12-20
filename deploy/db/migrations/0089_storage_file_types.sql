-- Dateitypen und Größen (#227): Dateien liegen auf demselben Origin wie die App; eine hochgeladene SVG mit Skript würde als Seite laufen.
-- Jeder Bucket nimmt nur noch die Typen und Endungen an, die er braucht. documents/ledger füllt sms-api (verschlüsselt), nicht der Browser.
update storage.buckets set
  allowed_mime_types = array['image/jpeg', 'image/png', 'image/webp', 'image/gif'], file_size_limit = 15 * 1024 * 1024
  where id in ('avatars', 'fundsachen');
update storage.buckets set
  allowed_mime_types = array['image/jpeg', 'image/png', 'image/webp', 'image/gif'], file_size_limit = 50 * 1024 * 1024
  where id = 'gallery';
update storage.buckets set
  allowed_mime_types = array['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'application/pdf', 'text/plain', 'text/csv',
    'application/msword', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'application/vnd.ms-excel', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    'application/vnd.ms-powerpoint', 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
    'application/vnd.oasis.opendocument.text', 'application/vnd.oasis.opendocument.spreadsheet', 'application/vnd.oasis.opendocument.presentation'],
  file_size_limit = 25 * 1024 * 1024
  where id in ('events', 'mail-attachments');

-- the extension of an object must be on the list of its bucket (the type is set by the uploader, the name is checked here)
create function app.object_ext_ok(bucket text, path text) returns boolean language sql immutable set search_path = '' as $$
  select coalesce(case
    when bucket in ('avatars', 'fundsachen', 'gallery') then ext in ('jpg', 'jpeg', 'png', 'webp', 'gif')
    when bucket in ('events', 'mail-attachments') then ext in ('jpg', 'jpeg', 'png', 'webp', 'gif', 'pdf', 'txt', 'csv', 'doc', 'docx', 'xls', 'xlsx', 'ppt', 'pptx', 'odt', 'ods', 'odp')
    else false end, false)
  from (select lower(substring(path from '\.([^./]+)$')) as ext) x $$;
revoke all on function app.object_ext_ok(text, text) from public;
grant execute on function app.object_ext_ok(text, text) to authenticated, service_role;

create or replace function app.can_write_object(bucket text, path text) returns boolean language sql stable security definer set search_path = '' as $$
  select case bucket
    when 'avatars' then case when split_part(path, '/', 2) = 'groups' then app.can(app.path_uuid(path, 1), 'groups.write')
      else app.can(app.path_uuid(path, 1), 'persons.write')
        or (app.can_act_for(app.path_uuid(path, 2))
            and exists (select 1 from public.persons p where p.id = app.path_uuid(path, 2) and p.organization_id = app.path_uuid(path, 1))) end
    when 'events' then app.can(app.path_uuid(path, 1), 'events.write')
    when 'fundsachen' then app.can(app.path_uuid(path, 1), 'fundsachen.write')
    when 'gallery' then app.can_upload_photos(app.path_uuid(path, 1))
    when 'mail-attachments' then app.can(app.path_uuid(path, 1), 'mails.write')
    else false end
  and app.path_uuid(path, 1) is not null
  and app.object_ext_ok(bucket, path) $$;
