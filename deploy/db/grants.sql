-- Re-applied after every migration run (idempotent). Migrations run as supabase_admin, whose
-- objects don't get Supabase's default grants. Anonymous visitors get no table access at all;
-- logged-in users get table privileges, and row-level security decides which rows.
revoke all on all tables in schema public from anon;
grant select, insert, update, delete on all tables in schema public to authenticated;
-- never for logged-in users, whatever default privileges say (#251)
revoke truncate, references, trigger on all tables in schema public from authenticated, anon;
-- notifications (#273): written only by sms-api; a login only marks its own as read
revoke insert, update on public.notifications from authenticated;
grant update (read_at) on public.notifications to authenticated;
-- Fahrtenmappen (#284): written only by app.offline_bundle(); a login only revokes its own
revoke insert, update, delete on public.offline_bundles from authenticated;
grant update (revoked_at) on public.offline_bundles to authenticated;
-- Vorfälle (#285): written only by sms-api (sealed text), read by the event's direct leaders
revoke insert, update, delete on public.event_incidents from authenticated;
-- Kassenbuch (#305, #306): closed years and cash count protocols are written only by their functions
revoke insert, update, delete on public.ledger_years, public.ledger_cash_counts from authenticated;
revoke update, delete on public.ledger_claims from authenticated;
-- the hook catalog (#63) comes with the migrations; logins only read it
revoke insert, update, delete on public.hook_events from authenticated;
grant all on all tables in schema public to service_role;
grant usage, select on all sequences in schema public to authenticated, service_role;
grant usage on schema app to anon, authenticated, service_role;
-- internal functions: only reachable through the security definer functions that call them
-- (re-asserted here so a broad grant in a later migration can't open them again)
revoke execute on function app.mail_recipient_rows(uuid), app.apply_config(jsonb), app.create_groups(uuid, uuid, jsonb),
  app.referenced_objects(uuid), app.organization_objects(uuid), app.import_org(jsonb, boolean),
  app.log_person(uuid, uuid, text, jsonb), app.apply_awards(uuid, jsonb),
  app.refresh_faces_status(uuid[]), app.audit(), app.audit_forget(), app.guard_post_author(), app.count_likes(),
  app.notify_feed_post(), app.person_family_accounts(uuid), app.event_family_accounts(uuid), app.subscribe_on_feed(),
  app.subscribe_on_registration(), app.apply_colors(uuid, jsonb), app.log_activity(), app.log_event(uuid, uuid, text, text, text, jsonb, jsonb),
  app.actor(), app.actor_via(), app.mask_activity(), app.mask_audit(), app.forget_person_activity(),
  app.retention_candidates(uuid), app.guard_mail_recipients(), app.guard_photo_files(), app.guard_roles(), app.guard_member_no(),
  app.website_data(uuid), app.website_events(uuid, timestamptz, timestamptz), app.website_calendars(uuid), app.website_names(uuid, uuid[]),
  app.offline_person(public.persons)
  from anon, authenticated, public;
-- sms-api reports the database's last migration (/api/version)
grant select on app.schema_migrations to service_role;
