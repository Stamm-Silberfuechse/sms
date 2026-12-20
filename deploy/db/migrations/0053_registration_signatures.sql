-- Digitale Unterschrift bei der Anmeldung (issue #143): jede Anmeldung über den öffentlichen Link wird unterschrieben. Das Bild der Unterschrift
-- liegt verschlüsselt (sms-api, DATA_KEY) in einer eigenen Tabelle, die nur lesen darf, wer `signatures.read` hat (Administration und
-- Stammesführung); geschrieben wird nur von sms-api bei der Anmeldung, gelesen über sms-api (jeder Abruf wird protokolliert).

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
    'documents.read', 'documents.write',
    'signatures.read'
  ]::text[] $$;

create table public.registration_signatures (
  submission_id uuid primary key,
  organization_id uuid not null,
  -- the picture (PNG, base64) as "enc:v1:…"
  image text not null check (app.is_sealed(image) and image <> ''),
  signed_name text not null,
  signed_at timestamptz not null default now(),
  -- which wording of the consent the signature belongs to
  consent_version text not null,
  foreign key (organization_id, submission_id) references public.registration_submissions (organization_id, id) on delete cascade
);
alter table public.registration_signatures enable row level security;
create policy read on public.registration_signatures for select to authenticated using (app.can(organization_id, 'signatures.read'));
-- no policies for writing: only sms-api (service role) stores a signature
