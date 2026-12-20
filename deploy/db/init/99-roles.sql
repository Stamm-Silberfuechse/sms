-- Passwords for the roles the services log in as. Every role has its own (DB_PASSWORD_*, made by generate-env.py);
-- an installation whose .env has none yet keeps POSTGRES_PASSWORD for all of them, as upstream does.
-- Differs from upstream docker/volumes/db/roles.sql: no supabase_functions_admin, which only
-- exists with the webhooks/edge-functions init script that this stack leaves out.
\set pgpass `echo "$POSTGRES_PASSWORD"`
\set pw_authenticator `echo "${DB_PASSWORD_AUTHENTICATOR:-$POSTGRES_PASSWORD}"`
\set pw_storage `echo "${DB_PASSWORD_STORAGE:-$POSTGRES_PASSWORD}"`
\set pw_auth `echo "${DB_PASSWORD_AUTH:-$POSTGRES_PASSWORD}"`
\set pw_pgbouncer `echo "${DB_PASSWORD_PGBOUNCER:-$POSTGRES_PASSWORD}"`

ALTER USER authenticator WITH PASSWORD :'pw_authenticator';
ALTER USER pgbouncer WITH PASSWORD :'pw_pgbouncer';
ALTER USER supabase_auth_admin WITH PASSWORD :'pw_auth';
ALTER USER supabase_storage_admin WITH PASSWORD :'pw_storage';
