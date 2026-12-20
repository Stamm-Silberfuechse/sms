-- Dateitypen (#227): Buckets nehmen nur ihre Typen an, Endungen werden geprüft. Rolled back.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select plan(8);

select is((select allowed_mime_types from storage.buckets where id = 'avatars'), array['image/jpeg', 'image/png', 'image/webp', 'image/gif'], 'avatars take images only');
select ok(not ('image/svg+xml' = any (select unnest(allowed_mime_types) from storage.buckets where id in ('avatars', 'gallery', 'fundsachen', 'events', 'mail-attachments'))), 'no bucket takes SVG');
select ok(not ('text/html' = any (select unnest(allowed_mime_types) from storage.buckets where id in ('events', 'mail-attachments'))), 'no bucket takes HTML');
select ok((select bool_and(file_size_limit is not null) from storage.buckets where id in ('avatars', 'gallery', 'fundsachen', 'events', 'mail-attachments')), 'every bucket has a size limit');
select ok(app.object_ext_ok('avatars', 'o/p/a.JPG'), 'jpg is fine in avatars');
select ok(not app.object_ext_ok('avatars', 'o/p/a.svg'), 'svg is refused in avatars');
select ok(app.object_ext_ok('events', 'o/e/x-plan.pdf') and app.object_ext_ok('mail-attachments', 'o/m/x.docx'), 'pdf and office are fine as attachments');
select ok(not app.object_ext_ok('events', 'o/e/x.html') and not app.object_ext_ok('events', 'o/e/x') and not app.object_ext_ok('documents', 'o/e/x.pdf'), 'html, no extension and foreign buckets are refused');

select * from finish();
rollback;
