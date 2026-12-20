-- Dateien pro Mitglied (issue #141): Dokumente wie die Foto-Einverständniserklärung oder das Führungszeugnis, je mit einem Tag, der in der
-- Organisationsverwaltung eingerichtet wird. Die Dateien liegen verschlüsselt (sms-api, DATA_KEY) im privaten Bucket "documents", nie öffentlich;
-- gelesen, hochgeladen und gelöscht wird nur über sms-api (jeder Abruf steht im Protokoll). Hier: Tags, Verzeichnis der Dateien, Rechte.

create or replace function app.permission_keys() returns text[] language sql immutable as $$
  select array[
    'all', 'org.admin',
    'persons.read', 'persons.write',
    'health.read', 'health.write',
    'bank.read', 'bank.write',
    'groups.read', 'groups.write',
    'events.write',
    'registrations.read', 'registrations.write',
    'attendance.read',
    'awards.read', 'awards.write',
    'faces.read', 'faces.write',
    'mails.read', 'mails.write', 'mails.approve',
    'galleries.write',
    'fundsachen.write',
    'feed.write',
    'media.read',
    'log.read',
    'fees.read', 'fees.write',
    'lists.write',
    'announcements.write',
    'documents.read', 'documents.write'
  ]::text[] $$;

create table public.file_tags (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations on delete cascade,
  name text not null check (length(trim(name)) between 1 and 80),
  position integer not null default 0,
  created_at timestamptz not null default now(),
  unique (organization_id, id)
);
create unique index file_tags_name on public.file_tags (organization_id, lower(trim(name)));
alter table public.file_tags enable row level security;
create policy read on public.file_tags for select to authenticated
  using (app.can(organization_id, 'documents.read') or app.can(organization_id, 'documents.write') or app.can(organization_id, 'org.admin'));
create policy write on public.file_tags for all to authenticated
  using (app.can(organization_id, 'org.admin')) with check (app.can(organization_id, 'org.admin'));

create table public.person_files (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations on delete cascade,
  person_id uuid not null,
  tag_id uuid not null,
  name text not null check (length(trim(name)) between 1 and 200),
  mime_type text not null default 'application/octet-stream',
  size integer not null default 0 check (size >= 0),
  -- object name in the bucket "documents": <organization>/<person>/<id>
  storage_path text not null,
  created_by uuid,
  created_at timestamptz not null default now(),
  foreign key (organization_id, person_id) references public.persons (organization_id, id) on delete cascade,
  -- a tag that still has files can't be deleted
  foreign key (organization_id, tag_id) references public.file_tags (organization_id, id) on delete restrict
);
create index person_files_person on public.person_files (person_id);
alter table public.person_files enable row level security;
create policy read on public.person_files for select to authenticated using (app.can(organization_id, 'documents.read'));
create policy write on public.person_files for all to authenticated
  using (app.can(organization_id, 'documents.write')) with check (app.can(organization_id, 'documents.write'));

insert into storage.buckets (id, name, public) values ('documents', 'documents', false) on conflict (id) do nothing;

-- the tags every organization starts with
create function app.seed_file_tags(org uuid) returns void language sql as $$
  insert into public.file_tags (organization_id, name, position) values
    (org, 'Foto-Einverständniserklärung', 1), (org, 'Führungszeugnis', 2)
  on conflict do nothing $$;
select app.seed_file_tags(id) from public.organizations;

create function app.seed_file_tags_trigger() returns trigger language plpgsql as $$
begin
  perform app.seed_file_tags(new.id);
  return new;
end $$;
create trigger seed_file_tags after insert on public.organizations
  for each row execute function app.seed_file_tags_trigger();

-- objects in "documents" no row refers to any more (e.g. after a member was deleted): for the cleanup in Verwaltung → Dateien
create function app.document_orphans(org uuid) returns table (name text, size bigint, created_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select o.name, coalesce((o.metadata ->> 'size')::bigint, 0), o.created_at
  from storage.objects o
  where o.bucket_id = 'documents' and split_part(o.name, '/', 1) = org::text
    and not exists (select 1 from public.person_files f where f.organization_id = org and f.storage_path = o.name)
$$;
revoke execute on function app.document_orphans(uuid), app.seed_file_tags(uuid) from anon, authenticated, public;
grant execute on function app.document_orphans(uuid), app.seed_file_tags(uuid) to service_role;
