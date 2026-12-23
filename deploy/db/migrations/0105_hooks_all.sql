-- Hooks for everything (#63). Until now a hook (migration 0045) could only react to Fundsachen and sent a mail or a push itself.
-- Now:
--   * public.hook_events is the catalog of everything that can happen (area + event, with labels, the notification title, the
--     permission that lets a role see such an event at all and the table whose row-level security decides per recipient). The app
--     builds the hook dialog from it; sms-api takes titles and links from it.
--   * a hook only says WHO hears about an event. sms-api writes exactly one notification per recipient login into the notification
--     center (public.notifications); whether it also goes out as a push and/or an e-mail is the recipient's choice in Mein Konto,
--     per kind (account_preferences 'push:<kind>' / 'mail:<kind>'). hooks.action is gone.
--   * every table with a hook event announces it through app.hook_announce() (pg_notify 'sms_notify', type 'hook'), but only when an
--     enabled hook listens for it or sms-api always notifies someone for it (standard recipients, e.g. the approvers of a mail).
--     Older announcements (ledger_pending, ledger_decided, ledger_claim, feed_post) stay as they are; sms-api maps them onto the
--     catalog, so hooks work for them too and nobody gets the same thing twice.

-- ---------------------------------------------------------------------------------------------
-- the catalog
-- ---------------------------------------------------------------------------------------------
create table public.hook_events (
  area text not null check (area ~ '^[a-z_]{1,40}$'),
  event text not null check (event ~ '^[a-z_]{1,40}$'),
  area_label text not null,                 -- "Fundsachen"
  label text not null,                      -- the event in the dialog: "angelegt"
  title text not null,                      -- the notification's title, followed by ": <object>": "Neue Fundsache"
  gate text,                                -- a role must hold this permission when nothing else can be checked (null: every member)
  check_table text,                         -- whose row-level security decides per recipient while the row exists (null: only the gate)
  path text not null default '',            -- the page of the app to open, {ref} = the object's id ('' = nothing to open)
  batch boolean not null default false,     -- many rows at once (photos, attendance): sms-api sends one notification per object and minute
  sort integer not null default 0,
  primary key (area, event)
);
alter table public.hook_events enable row level security;
create policy read on public.hook_events for select to authenticated using (true);

insert into public.hook_events (area, event, area_label, label, title, gate, check_table, path, batch, sort) values
  ('fundsachen', 'created', 'Fundsachen', 'angelegt', 'Neue Fundsache', null, 'fundsachen', '/fundsachen?id={ref}', false, 100),
  ('fundsachen', 'updated', 'Fundsachen', 'geändert', 'Fundsache geändert', null, 'fundsachen', '/fundsachen?id={ref}', false, 101),
  ('fundsachen', 'claimed', 'Fundsachen', 'als abgeholt markiert', 'Fundsache abgeholt', null, 'fundsachen', '/fundsachen?id={ref}', false, 102),
  ('fundsachen', 'archived', 'Fundsachen', 'archiviert', 'Fundsache archiviert', null, 'fundsachen', '/fundsachen?id={ref}', false, 103),
  ('fundsachen', 'deleted', 'Fundsachen', 'gelöscht', 'Fundsache gelöscht', null, 'fundsachen', '', false, 104),
  ('fundsachen', 'owner_reported', 'Fundsachen', 'jemand meldet sich als Besitzer*in', 'Besitzer*in meldet sich', 'fundsachen.write', 'fundsache_claims', '/fundsachen?id={ref}', false, 105),

  ('termine', 'created', 'Termine', 'angelegt', 'Neuer Termin', 'events.write', 'events', '/termine/{ref}', false, 200),
  ('termine', 'updated', 'Termine', 'Titel, Zeit, Ort oder Beschreibung geändert', 'Termin geändert', 'events.write', 'events', '/termine/{ref}', false, 201),
  ('termine', 'deleted', 'Termine', 'gelöscht (abgesagt)', 'Termin gelöscht', 'events.write', 'events', '', false, 202),

  ('anmeldungen', 'registered', 'Anmeldungen zu Terminen', 'neue Anmeldung', 'Neue Anmeldung', 'registrations.read', 'event_registrations', '/termine/{ref}', false, 300),
  ('anmeldungen', 'cancelled', 'Anmeldungen zu Terminen', 'Abmeldung', 'Abmeldung', 'registrations.read', 'event_registrations', '/termine/{ref}', false, 301),
  ('anmeldungen', 'paid', 'Anmeldungen zu Terminen', 'als bezahlt markiert', 'Anmeldung bezahlt', 'registrations.read', 'event_registrations', '/termine/{ref}', false, 302),

  ('zugaenge', 'registered', 'Zugänge', 'neue Registrierung wartet auf Freischaltung', 'Neue Registrierung', 'persons.write', null, '/verwaltung/zugaenge?tab=freischaltungen', false, 400),
  ('zugaenge', 'invitation_accepted', 'Zugänge', 'Einladung angenommen', 'Einladung angenommen', 'persons.write', 'login_invitations', '/mitglieder/{ref}', false, 401),
  ('zugaenge', 'blocked', 'Zugänge', 'gesperrt oder abgelehnt', 'Zugang gesperrt', 'persons.write', null, '/verwaltung/zugaenge', false, 402),

  ('rundmails', 'pending', 'Rundmails', 'wartet auf Freigabe', 'Rundmail wartet auf Freigabe', 'mails.read', 'mails', '/mails/{ref}', false, 500),
  ('rundmails', 'approved', 'Rundmails', 'freigegeben', 'Rundmail freigegeben', 'mails.read', 'mails', '/mails/{ref}', false, 501),
  ('rundmails', 'rejected', 'Rundmails', 'zurückgewiesen', 'Rundmail zurückgewiesen', 'mails.read', 'mails', '/mails/{ref}', false, 502),
  ('rundmails', 'sent', 'Rundmails', 'verschickt', 'Rundmail verschickt', 'mails.read', 'mails', '/mails/{ref}', false, 503),
  ('rundmails', 'failed', 'Rundmails', 'Versand fehlgeschlagen', 'Rundmail nicht verschickt', 'mails.read', 'mails', '/mails/{ref}', false, 504),

  ('kassenbuch', 'pending', 'Kassenbuch', 'Buchung wartet auf Freigabe', 'Buchung wartet auf Freigabe', 'ledger.read', 'ledger_entries', '/kassenbuch', false, 600),
  ('kassenbuch', 'approved', 'Kassenbuch', 'Buchung freigegeben', 'Buchung freigegeben', 'ledger.read', 'ledger_entries', '/kassenbuch', false, 601),
  ('kassenbuch', 'rejected', 'Kassenbuch', 'Buchung zurückgewiesen', 'Buchung zurückgewiesen', 'ledger.read', 'ledger_entries', '/kassenbuch', false, 602),

  ('auslagen', 'submitted', 'Auslagen', 'eingereicht', 'Neue Auslage', 'ledger.read', 'ledger_claims', '/kassenbuch?tab=claims', false, 700),
  ('auslagen', 'checked', 'Auslagen', 'geprüft', 'Auslage geprüft', 'ledger.read', 'ledger_claims', '/kassenbuch?tab=claims', false, 701),
  ('auslagen', 'approved', 'Auslagen', 'genehmigt', 'Auslage genehmigt', 'ledger.read', 'ledger_claims', '/kassenbuch?tab=claims', false, 702),
  ('auslagen', 'rejected', 'Auslagen', 'abgelehnt', 'Auslage abgelehnt', 'ledger.read', 'ledger_claims', '/kassenbuch?tab=claims', false, 703),
  ('auslagen', 'paid', 'Auslagen', 'erstattet', 'Auslage erstattet', 'ledger.read', 'ledger_claims', '/kassenbuch?tab=claims', false, 704),

  ('lastschriften', 'created', 'Beiträge und Lastschriften', 'Lastschrift-Datei erstellt', 'Neue Lastschrift', 'fees.read', 'sepa_runs', '/finanzen', false, 800),
  ('lastschriften', 'deleted', 'Beiträge und Lastschriften', 'Lastschrift rückgängig gemacht', 'Lastschrift rückgängig gemacht', 'fees.read', 'sepa_runs', '/finanzen', false, 801),

  ('fotos', 'gallery_created', 'Fotos', 'Galerie angelegt', 'Neue Galerie', 'galleries.write', 'galleries', '/fotos/{ref}', false, 900),
  ('fotos', 'photos_added', 'Fotos', 'neue Fotos hochgeladen (zusammengefasst je Galerie)', 'Neue Fotos', 'galleries.write', 'galleries', '/fotos/{ref}', true, 901),
  ('fotos', 'published', 'Fotos', 'Galerie veröffentlicht', 'Galerie veröffentlicht', 'galleries.write', 'galleries', '/fotos/{ref}', false, 902),
  ('fotos', 'gallery_deleted', 'Fotos', 'Galerie gelöscht', 'Galerie gelöscht', 'galleries.write', 'galleries', '', false, 903),

  ('feed', 'posted', 'Live-Feed', 'neuer Beitrag', 'Neuer Beitrag im Live-Feed', 'feed.write', 'event_posts', '/termine/{ref}/feed', false, 1000),

  ('tickets', 'created', 'Feedback', 'neues Feedback', 'Neues Feedback', 'tickets.read', 'tickets', '/verwaltung/tickets', false, 1100),
  ('tickets', 'status', 'Feedback', 'Status geändert', 'Feedback bearbeitet', 'tickets.read', 'tickets', '/verwaltung/tickets', false, 1101),

  ('ankuendigungen', 'created', 'Ankündigungen', 'neue Ankündigung', 'Neue Ankündigung', 'announcements.write', 'announcements', '/', false, 1200),

  ('dokumente', 'uploaded', 'Dokumente', 'Dokument hochgeladen', 'Neues Dokument', 'documents.read', 'person_files', '/mitglieder/{ref}', false, 1300),
  ('dokumente', 'deleted', 'Dokumente', 'Dokument gelöscht', 'Dokument gelöscht', 'documents.read', 'person_files', '/mitglieder/{ref}', false, 1301),
  ('dokumente', 'clearance', 'Dokumente', 'Führungszeugnis eingesehen', 'Führungszeugnis eingesehen', 'documents.read', 'person_clearances', '/mitglieder/{ref}', false, 1302),

  ('mitglieder', 'created', 'Mitglieder', 'angelegt', 'Neues Mitglied', 'persons.read', 'persons', '/mitglieder/{ref}', false, 1400),
  ('mitglieder', 'updated', 'Mitglieder', 'Stammdaten geändert', 'Mitglied geändert', 'persons.read', 'persons', '/mitglieder/{ref}', false, 1401),
  ('mitglieder', 'status', 'Mitglieder', 'Status geändert (z. B. ausgetreten)', 'Mitgliedsstatus geändert', 'persons.read', 'persons', '/mitglieder/{ref}', false, 1402),
  ('mitglieder', 'deleted', 'Mitglieder', 'gelöscht', 'Mitglied gelöscht', 'persons.read', 'persons', '', false, 1403),

  ('gruppen', 'joined', 'Gruppen', 'Mitglied aufgenommen', 'Neu in einer Gruppe', 'groups.read', 'group_memberships', '/mitglieder/{ref}', false, 1500),
  ('gruppen', 'left', 'Gruppen', 'Mitglied ausgetragen', 'Aus einer Gruppe ausgetragen', 'groups.read', 'group_memberships', '/mitglieder/{ref}', false, 1501),

  ('anwesenheit', 'recorded', 'Anwesenheit', 'eingetragen (zusammengefasst je Termin)', 'Anwesenheit eingetragen', 'attendance.read', 'event_attendance', '/termine/{ref}', true, 1600),

  ('auszeichnungen', 'awarded', 'Auszeichnungen', 'verliehen', 'Auszeichnung verliehen', 'awards.read', 'person_awards', '/mitglieder/{ref}', false, 1700);

-- ---------------------------------------------------------------------------------------------
-- hooks: the event comes from the catalog, the channel from the recipient
-- ---------------------------------------------------------------------------------------------
alter table public.hooks drop constraint hooks_area_check;
alter table public.hooks drop constraint hooks_event_check;
alter table public.hooks add foreign key (area, event) references public.hook_events (area, event) on update cascade;
alter table public.hooks drop column action;

-- ---------------------------------------------------------------------------------------------
-- Mein Konto: per kind of notification a push and a mail switch. Kinds:
--   hooks         what the administration set up (Verwaltung → Benachrichtigungen)
--   tasks         something waits for you: approvals (mails, bookings, claims), new registrations
--   personal      about your own things: your claim, your booking, your feedback
--   feed          live feed of an event
--   announcement  announcements of the organization
-- 'push' stays the master switch of all pushes, 'newsletter' the newsletter opt-out. The old push switches 'feed' and 'hooks'
-- become 'push:feed' and 'push:hooks'. Defaults (no row): see DEFAULTS in deploy/api/src/push.js and src/utils/notificationKinds.ts.
-- ---------------------------------------------------------------------------------------------
alter table public.account_preferences drop constraint account_preferences_key_check;
insert into public.account_preferences (account_id, key, enabled, updated_at)
select account_id, 'push:' || key, enabled, updated_at from public.account_preferences where key in ('feed', 'hooks')
on conflict do nothing;
delete from public.account_preferences where key in ('feed', 'hooks');
alter table public.account_preferences add constraint account_preferences_key_check
  check (key in ('push', 'newsletter') or key ~ '^(push|mail):(hooks|tasks|personal|feed|announcement)$');

-- ---------------------------------------------------------------------------------------------
-- announcing
-- ---------------------------------------------------------------------------------------------
-- "Lea S.": the short name used in notification texts (never more than first name and initial)
create function app.short_name(person uuid) returns text language sql stable security definer set search_path = '' as $$
  select coalesce((select p.first_name || coalesce(' ' || nullif(left(p.last_name, 1), '') || '.', '') from public.persons p where p.id = person), '') $$;

-- is anybody interested? Not during maintenance (app.skip_activity) or outside a request (imports, migrations); else when sms-api always
-- notifies someone for it (always) or an enabled hook listens
create function app.hook_wanted(org uuid, area text, event text, always boolean) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(current_setting('app.skip_activity', true), '') <> 'on' and app.actor_via() <> 'system'
     and (always or exists (select 1 from public.hooks h
                            where h.organization_id = org and h.area = hook_wanted.area and h.event = hook_wanted.event and h.enabled)) $$;

/*
 * Tells sms-api that something happened. key: the columns that find the row in check_table (row-level security per recipient),
 * ref: the id for the link, title: the object ("Jacke", "Sommerlager"), detail: one more line (no health or bank data, ever),
 * created_by: the login that created the object (recipient "Ersteller*in"), always: sms-api has standard recipients for it.
 */
create function app.hook_announce(org uuid, area text, event text, key jsonb, ref uuid, title text, detail text default '',
  created_by uuid default null, always boolean default false) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if app.hook_wanted(org, area, event, always) then
    perform pg_notify('sms_notify', jsonb_build_object(
      'type', 'hook', 'area', area, 'event', event, 'org', org, 'key', key, 'ref', ref,
      'title', left(coalesce(title, ''), 200), 'detail', left(coalesce(detail, ''), 300), 'created_by', created_by, 'by', app.actor())::text);
  end if;
end $$;
revoke execute on function app.short_name(uuid), app.hook_wanted(uuid, text, text, boolean), app.hook_announce(uuid, text, text, jsonb, uuid, text, text, uuid, boolean) from anon, authenticated, public;

-- Fundsachen (restated from 0045 through the helper) and reports of owners
create or replace function app.notify_fundsache() returns trigger language plpgsql security definer set search_path = '' as $$
declare
  row_ public.fundsachen := coalesce(new, old);
begin
  perform app.hook_announce(row_.organization_id, 'fundsachen',
    app.fundsache_hook_event(case when tg_op = 'INSERT' then null else old end, case when tg_op = 'DELETE' then null else new end),
    jsonb_build_object('id', row_.id), row_.id, row_.title, '', row_.created_by);
  return null;
end $$;

create function app.notify_fundsache_claim() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  perform app.hook_announce(new.organization_id, 'fundsachen', 'owner_reported', jsonb_build_object('id', new.id), new.fundsache_id,
    (select f.title from public.fundsachen f where f.id = new.fundsache_id), new.name,
    (select f.created_by from public.fundsachen f where f.id = new.fundsache_id));
  return null;
end $$;
create trigger notify after insert on public.fundsache_claims for each row execute function app.notify_fundsache_claim();

-- Termine: single events (the dates of a series would flood everyone; a series is set up once and changes as a whole)
create function app.notify_event() returns trigger language plpgsql security definer set search_path = '' as $$
declare
  row_ public.events := coalesce(new, old);
  ev text;
  watched text[] := array['title', 'starts_at', 'ends_at', 'all_day', 'location', 'description'];
begin
  if row_.series_id is not null then
    return null;
  end if;
  ev := case tg_op when 'INSERT' then 'created' when 'DELETE' then 'deleted' else 'updated' end;
  if ev = 'updated' and not exists (select 1 from unnest(watched) c where to_jsonb(new) -> c is distinct from to_jsonb(old) -> c) then
    return null;
  end if;
  perform app.hook_announce(row_.organization_id, 'termine', ev, jsonb_build_object('id', row_.id), row_.id, row_.title,
    to_char(row_.starts_at at time zone 'Europe/Berlin', case when row_.all_day then 'DD.MM.YYYY' else 'DD.MM.YYYY, HH24:MI "Uhr"' end),
    row_.created_by);
  return null;
end $$;
create trigger notify after insert or update or delete on public.events for each row execute function app.notify_event();

-- Anmeldungen: new (or back from cancelled), cancelled, paid
create function app.notify_registration() returns trigger language plpgsql security definer set search_path = '' as $$
declare
  ev text;
begin
  ev := case
    when tg_op = 'INSERT' and new.status = 'registered' then 'registered'
    when tg_op = 'UPDATE' and new.status = 'registered' and old.status <> 'registered' then 'registered'
    when tg_op = 'UPDATE' and new.status = 'cancelled' and old.status <> 'cancelled' then 'cancelled'
    when tg_op = 'UPDATE' and new.paid and not old.paid then 'paid'
  end;
  if ev is null then
    return null;
  end if;
  perform app.hook_announce(new.organization_id, 'anmeldungen', ev, jsonb_build_object('id', new.id), new.event_id,
    (select e.title from public.events e where e.id = new.event_id),
    new.first_name || coalesce(' ' || nullif(left(new.last_name, 1), '') || '.', ''),
    (select s.account_id from public.registration_submissions s where s.id = new.submission_id));
  return null;
end $$;
create trigger notify after insert or update on public.event_registrations for each row execute function app.notify_registration();

-- Zugänge: an invitation was accepted, a login was blocked or rejected
create function app.notify_invitation() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.accepted_at is not null and old.accepted_at is null then
    perform app.hook_announce(new.organization_id, 'zugaenge', 'invitation_accepted', jsonb_build_object('id', new.id), new.person_id,
      app.short_name(new.person_id), '', new.created_by);
  end if;
  return null;
end $$;
create trigger notify after update on public.login_invitations for each row execute function app.notify_invitation();

create function app.notify_login_block() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  perform app.hook_announce(new.organization_id, 'zugaenge', 'blocked', null, null,
    coalesce((select nullif(a.name, '') from public.accounts a where a.id = new.account_id), (select a.email from public.accounts a where a.id = new.account_id), ''),
    case new.reason when 'rejected' then 'Registrierung abgelehnt' else 'Zugang gesperrt' end, null);
  return null;
end $$;
create trigger notify after insert on public.login_blocks for each row execute function app.notify_login_block();

-- Rundmails: replaces app.notify_mail_pending() of 0012 (the approvers are standard recipients of 'pending')
create or replace function app.notify_mail_pending() returns trigger language plpgsql security definer set search_path = '' as $$
declare
  ev text := case new.status when 'pending' then 'pending' when 'approved' then 'approved' when 'rejected' then 'rejected'
                             when 'sent' then 'sent' when 'failed' then 'failed' end;
begin
  if ev is not null and new.status is distinct from old.status then
    perform app.hook_announce(new.organization_id, 'rundmails', ev, jsonb_build_object('id', new.id), new.id,
      coalesce(nullif(new.subject, ''), '(ohne Betreff)'), '', new.created_by, ev = 'pending');
  end if;
  return null;
end $$;

-- Lastschriften: a SEPA file was made or undone (never account data: reference, number and sum only)
create function app.notify_sepa_run() returns trigger language plpgsql security definer set search_path = '' as $$
declare
  row_ public.sepa_runs := coalesce(new, old);
begin
  perform app.hook_announce(row_.organization_id, 'lastschriften', case tg_op when 'INSERT' then 'created' else 'deleted' end,
    jsonb_build_object('id', row_.id), row_.id, row_.reference,
    row_.count || ' Lastschriften, ' || replace(to_char(row_.total, 'FM999999990.00'), '.', ',') || ' €, Einzug am ' || to_char(row_.collection_date, 'DD.MM.YYYY'),
    row_.created_by);
  return null;
end $$;
create trigger notify after insert or delete on public.sepa_runs for each row execute function app.notify_sepa_run();

-- Fotos: galleries, and new photos (sms-api sums them up per gallery)
create function app.notify_gallery() returns trigger language plpgsql security definer set search_path = '' as $$
declare
  row_ public.galleries := coalesce(new, old);
  ev text := case
    when tg_op = 'INSERT' then 'gallery_created'
    when tg_op = 'DELETE' then 'gallery_deleted'
    when new.published and not old.published then 'published'
  end;
begin
  if ev is not null then
    perform app.hook_announce(row_.organization_id, 'fotos', ev, jsonb_build_object('id', row_.id), row_.id, row_.title, '', row_.created_by);
  end if;
  return null;
end $$;
create trigger notify after insert or update or delete on public.galleries for each row execute function app.notify_gallery();

create function app.notify_gallery_photo() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  perform app.hook_announce(new.organization_id, 'fotos', 'photos_added', jsonb_build_object('id', new.gallery_id), new.gallery_id,
    (select g.title from public.galleries g where g.id = new.gallery_id), '', (select g.created_by from public.galleries g where g.id = new.gallery_id));
  return null;
end $$;
create trigger notify after insert on public.gallery_photos for each row execute function app.notify_gallery_photo();

-- Feedback: new tickets and status changes (the text is shortened; the reporter's name is what they gave)
create function app.notify_ticket() returns trigger language plpgsql security definer set search_path = '' as $$
declare
  kinds constant jsonb := '{"wunsch": "Wunsch", "fehler": "Fehler", "aenderung": "Änderung"}';
  states constant jsonb := '{"offen": "offen", "in_arbeit": "in Arbeit", "erledigt": "erledigt", "abgelehnt": "abgelehnt"}';
  text_ text := regexp_replace(btrim(new.message), '\s+', ' ', 'g');
begin
  if tg_op = 'INSERT' then
    perform app.hook_announce(new.organization_id, 'tickets', 'created', jsonb_build_object('id', new.id), new.id, kinds ->> new.kind,
      case when length(text_) > 140 then left(text_, 139) || '…' else text_ end, new.created_by);
  elsif new.status is distinct from old.status then
    perform app.hook_announce(new.organization_id, 'tickets', 'status', jsonb_build_object('id', new.id), new.id, kinds ->> new.kind,
      'jetzt ' || (states ->> new.status), new.created_by);
  end if;
  return null;
end $$;
create trigger notify after insert or update on public.tickets for each row execute function app.notify_ticket();

-- Ankündigungen
create function app.notify_announcement() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  perform app.hook_announce(new.organization_id, 'ankuendigungen', 'created', jsonb_build_object('id', new.id), new.id, new.title, '', new.created_by);
  return null;
end $$;
create trigger notify after insert on public.announcements for each row execute function app.notify_announcement();

-- Dokumente: only the tag is named, never the file name (it may say more than the reader may know, e.g. "Attest …")
create function app.notify_person_file() returns trigger language plpgsql security definer set search_path = '' as $$
declare
  row_ public.person_files := coalesce(new, old);
begin
  perform app.hook_announce(row_.organization_id, 'dokumente', case tg_op when 'INSERT' then 'uploaded' else 'deleted' end,
    jsonb_build_object('id', row_.id), row_.person_id, app.short_name(row_.person_id),
    coalesce((select t.name from public.file_tags t where t.id = row_.tag_id), ''), row_.created_by);
  return null;
end $$;
create trigger notify after insert or delete on public.person_files for each row execute function app.notify_person_file();

-- the result of the check never goes into a notification
create function app.notify_clearance() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  perform app.hook_announce(new.organization_id, 'dokumente', 'clearance', jsonb_build_object('id', new.id), new.person_id,
    app.short_name(new.person_id), '', new.checked_by);
  return null;
end $$;
create trigger notify after insert on public.person_clearances for each row execute function app.notify_clearance();

-- Mitglieder: which fields changed is not said (sms-api only knows the name)
create function app.notify_person() returns trigger language plpgsql security definer set search_path = '' as $$
declare
  row_ public.persons := coalesce(new, old);
  states constant jsonb := '{"applicant": "Anwärter*in", "active": "aktiv", "paused": "pausiert", "former": "ehemalig", "none": "kein Mitglied"}';
  ev text;
  detail text := '';
begin
  if tg_op = 'INSERT' then
    ev := 'created';
  elsif tg_op = 'DELETE' then
    ev := 'deleted';
  elsif new.status is distinct from old.status then
    ev := 'status';
    detail := 'jetzt ' || (states ->> new.status::text);
  elsif to_jsonb(new) - array['updated_at', 'updated_by'] is distinct from to_jsonb(old) - array['updated_at', 'updated_by'] then
    ev := 'updated';
  else
    return null;
  end if;
  perform app.hook_announce(row_.organization_id, 'mitglieder', ev, jsonb_build_object('id', row_.id), row_.id,
    row_.first_name || coalesce(' ' || nullif(left(row_.last_name, 1), '') || '.', ''), detail, row_.created_by);
  return null;
end $$;
create trigger notify after insert or update or delete on public.persons for each row execute function app.notify_person();

-- Gruppen
create function app.notify_membership() returns trigger language plpgsql security definer set search_path = '' as $$
declare
  row_ public.group_memberships := coalesce(new, old);
begin
  perform app.hook_announce(row_.organization_id, 'gruppen', case tg_op when 'INSERT' then 'joined' else 'left' end,
    jsonb_build_object('group_id', row_.group_id, 'person_id', row_.person_id), row_.person_id, app.short_name(row_.person_id),
    coalesce((select g.name from public.groups g where g.id = row_.group_id), '') || case when row_.function = 'leader' then ' (Leitung)' else '' end, null);
  return null;
end $$;
create trigger notify after insert or delete on public.group_memberships for each row execute function app.notify_membership();

-- Anwesenheit (summed up per event by sms-api; no names)
create function app.notify_attendance() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  perform app.hook_announce(new.organization_id, 'anwesenheit', 'recorded', jsonb_build_object('event_id', new.event_id), new.event_id,
    (select e.title from public.events e where e.id = new.event_id), '', (select e.created_by from public.events e where e.id = new.event_id));
  return null;
end $$;
create trigger notify after insert or update on public.event_attendance for each row execute function app.notify_attendance();

-- Auszeichnungen
create function app.notify_award() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  perform app.hook_announce(new.organization_id, 'auszeichnungen', 'awarded', jsonb_build_object('id', new.id), new.person_id,
    app.short_name(new.person_id),
    coalesce((select s.name from public.award_stages s where s.organization_id = new.organization_id and s.key = new.stage), new.stage), new.created_by);
  return null;
end $$;
create trigger notify after insert on public.person_awards for each row execute function app.notify_award();

revoke execute on function app.notify_fundsache(), app.notify_fundsache_claim(), app.notify_event(), app.notify_registration(),
  app.notify_invitation(), app.notify_login_block(), app.notify_mail_pending(), app.notify_sepa_run(), app.notify_gallery(),
  app.notify_gallery_photo(), app.notify_ticket(), app.notify_announcement(), app.notify_person_file(), app.notify_clearance(),
  app.notify_person(), app.notify_membership(), app.notify_attendance(), app.notify_award()
  from anon, authenticated, public;
