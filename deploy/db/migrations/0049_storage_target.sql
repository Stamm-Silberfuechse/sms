-- Where the files live (issue #110): one storage for the whole installation (this server, S3, Nextcloud/WebDAV or Google Drive), set up in the
-- app under Verwaltung → Organisation → Speicher. Credentials are encrypted by sms-api (SETTINGS_KEY) and never readable by a browser:
-- there is no policy, only sms-api (service role) reads and writes the table.

create table public.storage_target (
  id boolean primary key default true check (id),
  kind text not null check (kind in ('local', 's3', 'nextcloud', 'gdrive')),
  config jsonb not null default '{}',       -- what is not secret: endpoint, bucket, folder, user ...
  secret_enc text,                          -- secrets as encrypted JSON (access keys, password, service account)
  next jsonb,                               -- target being moved to: {kind, config, secret_enc}
  job jsonb,                                -- state of the move: {state, job_id, started_at, error}
  updated_at timestamptz not null default now(),
  updated_by uuid
);
alter table public.storage_target enable row level security;
