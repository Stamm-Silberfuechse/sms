# SMS backend: Supabase with Authentik as the only login

The platform keeps its data in a self-hosted, slimmed-down Supabase. **There is no Supabase Auth
(GoTrue).** Users sign in at Authentik; the SPA sends Authentik's access token straight to the
Supabase services, and each of them verifies it against Authentik's public key.

```
browser ──PKCE──▶ Authentik (OIDC provider "sms-dev", public client)
   │  access token (RS256, sub = Authentik user UUID, role = authenticated)
   ▼
Caddy  /rest/v1 ─▶ PostgREST ─┐
       /realtime/v1 ─▶ Realtime ├─▶ Postgres (row-level security via auth.uid())
       /storage/v1 ─▶ Storage ──┘
```

## What runs (`compose.yaml`)

| Service | Image | Port (127.0.0.1) | Memory cap |
|---|---|---|---|
| db | `supabase/postgres` 17.6 | 54322 | 1 GB |
| rest | `postgrest/postgrest` 14 | 8130 | 192 MB |
| realtime | `supabase/realtime` 2.143 | 8131 | 512 MB |
| storage | `supabase/storage-api` 1.81 (local disk, or S3 through `gateway`) | 8132 | 256 MB |
| gateway (profile `gateway`) | `rclone/rclone` 1.75.1: S3 server in front of this server's volume, S3, Nextcloud or Google Drive | – | 256 MB |

Left out on purpose: GoTrue, the Kong/Envoy gateway (the reverse proxy routes the three paths,
see below), Studio, analytics/Logflare, imgproxy, edge functions. Idle footprint ≈ 400 MB.

**Logs (#88, data protection):** every service logs through `x-logging` (json-file, 3 × 10 MB, overwritten continuously; recreating a
container deletes its logs). sms-api writes a request as method, path without the query string and the client address shortened to its
network (IPv4 /24, IPv6 /48; `api/src/logging.js`), never headers, port or body. The privacy notice (`docs/datenschutz.html` 4.1) says so;
change both together.

## Setup

1. **Authentik:** an OAuth2/OIDC provider + application `sms-dev` (see `authentik/blueprints/sms-dev-oidc.yaml`
   in the operator's stacks repo): public client, PKCE, `sub_mode: user_uuid`, scopes
   `openid email profile offline_access` plus a custom scope **`supabase`** whose mapping returns
   `{"role": "authenticated"}` (Supabase picks the database role from that claim).
2. **Secrets:** `python3 generate-env.py --issuer https://<authentik>/application/o/sms/ --public-url https://<platform>`
   writes `.env` (mode 600, git-ignored). Re-run it after rotating Authentik's signing key; it keeps
   all other secrets and only refreshes `JWT_JWKS`.
3. `docker compose up -d`. The first start initializes the database (≈1 min).
4. **Reverse proxy** (Caddy example, same origin as the SPA):

   ```
   handle_path /rest/v1/*     { reverse_proxy 127.0.0.1:8130 }
   handle_path /storage/v1/*  { reverse_proxy 127.0.0.1:8132 { header_up X-Forwarded-Prefix /storage/v1 } }
   handle_path /realtime/v1/api/* { rewrite * /api{uri}    reverse_proxy 127.0.0.1:8131 { header_up Host realtime-dev.sms } }
   handle_path /realtime/v1/*     { rewrite * /socket{uri} reverse_proxy 127.0.0.1:8131 { header_up Host realtime-dev.sms } }
   ```
   Realtime takes its tenant from the first label of the Host header, hence `realtime-dev.…`.
   Realtime accepts only logged-in users (#16): it gets keys of its own (`REALTIME_JWT_JWKS` = only Authentik's keys,
   `REALTIME_JWT_SECRET` = a random key nothing signs with), so the public `ANON_KEY` is refused when connecting and the app
   connects with the user's access token. The tenant is re-created from these on every start of the container, with the limits
   set in `compose.yaml` (`TENANT_MAX_*`). After rotating Authentik's signing key run `generate-env.py` again (without arguments,
   it reads issuer and URL from `.env`) and recreate the services.
5. **Database schema:** `python3 sms-admin.py migrate` applies `db/migrations/*.sql` (tracked in
   `app.schema_migrations`, each file in one transaction) and re-applies `db/grants.sql`.
   `python3 sms-admin.py test` runs the access tests in `db/tests/` (pgTAP, rolled back).
6. **Organizations:** copy `sms.config.example.yaml` to `sms.config.yaml` (git-ignored), adjust it, then
   `AUTHENTIK_ADMIN_TOKEN=… python3 sms-admin.py provision` (`--check` first to see what it would do).
   It creates or updates each organization with its roles, group kinds, custom fields, calendars and
   initial group tree, and one Authentik group per role. Safe to re-run. `status` shows the result.
7. **Data:** `python3 sms-admin.py import FILE [--replace]` loads an organization's data in the
   import format described in `IMPORT.md` (placeholder data: see there). `link ORG REF EMAIL` connects an
   Authentik login to an imported person.

## Several installations on one host (dev and beta)

The same code runs as separate installations, each with its own checkout, `.env`, database, files and Authentik provider:

| | dev | beta |
|---|---|---|
| address | `dev.sms.stamm-silberfuechse.de` | `beta.sms.stamm-silberfuechse.de` |
| checkout | `/opt/stacks/sms-dev` (working copy) | `/opt/stacks/sms-beta` (clone, updated with `deploy/update.sh`) |
| compose project / API image | `sms-dev` / `sms-api:dev` | `sms-beta` / `sms-api:beta` |
| ports (db, rest, realtime, storage, api) | 54322, 8130, 8131, 8132, 8133 | 54323, 8140, 8141, 8142, 8143 |
| app files for Caddy | `caddy/site/sms-dev` | `caddy/site/sms-beta` |
| Authentik | provider/app `sms-dev` (client id `sms-dev`, shown as "SMS Dev"), admins + "SMS Dev Testzugang" | provider/app `sms-beta` (client id `sms-beta`), admins + "SMS Beta Nutzer" |
| data | placeholder data (Faker), e2e tests run here | real users (invited), a little mock data |
| stage in `sms.config.yaml` | `development` | `beta` |
| mail | test mode | real (`MAIL_DRY_RUN=false`) |
| runs | only while it is worked on | always |

How they are kept apart:

- `COMPOSE_PROJECT_NAME`, the ports (`DB_PORT`, `REST_PORT`, `REALTIME_PORT`, `STORAGE_PORT`, `API_PORT`), `API_IMAGE`, `SITE_DIR` and
  `AUTHENTIK_INVITATION_FLOW` come from the installation's `.env`; `generate-env.py` creates the secrets (each installation has
  its own `DATA_KEY`, `SETTINGS_KEY`, database password and VAPID keys). Everything else is the same code.
- Each Authentik provider signs with its own key (dev: "SMS Dev signing", beta: "SMS Beta signing"; a new installation gets its own
  key pair too, never the shared self-signed certificate) and each installation's
  `JWT_JWKS` holds only its own, so **a token of one is worthless at the other**: the test accounts of the e2e runs can never reach the
  beta's data. PostgREST also demands the installation's client id as audience (`PGRST_JWT_AUD`; Authentik puts it into every
  access token, our `ANON_KEY`/`SERVICE_ROLE_KEY` carry it), and every database role the services use has its own password
  (`DB_PASSWORD_*`; `sms-admin.py roles` sets them). `python3 check-tokens.py` proves that tokens for another installation are refused.
  Renewing: `generate-env.py ... --renew jwt` (new `JWT_SECRET` and service keys) or `--renew roles` (new role passwords, then
  `sms-admin.py roles`), then `docker compose up -d --force-recreate` and rebuild the app (the anon key is in its config).
  Each installation has its own service account.
- **Access to an installation's app** = membership in its Authentik access group (`platform.authentik.access_group` in `sms.config.yaml`:
  beta "SMS Beta Nutzer", dev "SMS Dev Testzugang"; superusers always). It's given automatically: the invitation flow does it for
  invited logins (the beta's own flow `sms-beta-invitation`), and sms-api does it when an administrator **approves a self-registered
  login, gives a role, or links a login to a member** in Verwaltung → Zugänge (`AUTHENTIK_ACCESS_GROUP`, written to `.env` by
  `sms-admin.py provision`). An approved login without a member sees "Noch nicht freigeschaltet" until it is linked.
- Each installation has its **own registration flow and waiting group** (`platform.authentik.registration_flow` / `pending_group`, blueprints
  `sms-dev-enrollment.yaml`, `sms-beta-enrollment.yaml`; `provision` writes `AUTHENTIK_REGISTRATION_FLOW` / `AUTHENTIK_PENDING_GROUP` to `.env`):
  the list of registrations waiting for approval in the app holds only the people who registered through this installation. The
  login gate (`pending-approval-login-gate.yaml`) keeps every group marked `sms.pending` out, like the shared "Pending Approval".
  Without the two keys an installation still uses the shared flow and group.
- Each installation has its **own Authentik service account** (`platform.authentik.service_account`: dev `sms-platform-dev`, beta
  `sms-platform-beta`) with its own role and token, so provisioning one never changes what the other may do. Blueprints: `authentik/blueprints/sms-beta-oidc.yaml`, `sms-beta-invitation-flow.yaml` (in the vps-stacks repo).
- `e2e/accounts.py` refuses to run unless the stage is `development`, and `sms-admin.py import --replace` as well.
- Caddy: one snippet `(sms)` in the Caddyfile with the ports and the site directory as arguments.

**Updating the beta** (from a tested commit of the development checkout, pushed to GitHub):

```
cd /opt/stacks/sms-beta/deploy && ./update.sh            # latest commit of the branch; or: ./update.sh <tag or commit>
```

It backs up the database (`~/backups/sms-beta/`, last ten kept), pulls, builds sms-api, runs the migrations, builds the app and
checks the API. Rolling back: check out the old commit, restore the dump, run the script again.

**Switching dev on and off** (frees about 0.7 GB; data stays):

```
cd /opt/stacks/sms-dev/deploy && docker compose stop       # off
cd /opt/stacks/sms-dev/deploy && docker compose start      # on
```

**Backups:** Backrest plan `sms-beta` (01:15: `deploy/` with `.env` and the database dump, plus the files volume `sms-beta_storage-data`),
plan `sms-dev` for dev (tolerates dev being off). **Mail:** `.env` has the server's SMTP settings (`SMTP_*`, password empty); the password
is entered in the app (Verwaltung → Organisation → Mail), which then uses the organization's own server settings.

A third installation (e.g. production) is the same recipe: checkout, `generate-env.py --issuer .../application/o/<slug>/`, `.env` extras,
`migrate`, `provision`, Authentik blueprint with its own key pair, Caddy block, Backrest plan.

## Frontend

`build-frontend.sh <web root>` builds the app in a `node:22-alpine` container, writes its runtime
config (`sms-admin.py frontend-config`: title, Authentik issuer and client id, Supabase URL and anon
key, branding) as `config.json` next to it and switches the web root atomically. Serve it as a
single-page app; the dev instance's Caddy block:

```
handle /assets/* {
	root * /srv/sms-dev
	header Cache-Control "public, max-age=31536000, immutable"
	file_server
}
handle {
	root * /srv/sms-dev
	header Cache-Control "no-cache"
	try_files {path} /index.html
	file_server
}
```

Sign-in: unauthenticated visitors are sent to Authentik right away (with an Authentik session that
returns without a prompt); after a logout the app shows its own login page instead. Logout ends
the Authentik session too (provider invalidation flow `default-invalidation-flow`).

## sms-api (our own service)

`api/` (Fastify, ~25 MB), behind `/api` on the app's origin. It verifies the user's Authentik token
and runs database work **as that user** (role `authenticated` + the token's claims, so all access
rules apply) or as `service_role` for its own bookkeeping.

| Route | What | Who |
|---|---|---|
| `POST /api/mails/:id/send`, `GET …/preview` | send a newsletter (all recipients in BCC, batches of 50), preview | `mails.approve` / readers of the mail |
| `GET /api/admin/logins`, `POST /api/admin/roles` | logins with their roles; give/take a role (= Authentik group) | `org.admin` (list also `persons.write`) |
| `GET/POST/DELETE /api/admin/persons/:id/login` | link a person to an existing login, or invite; unlink | `persons.write` |
| `POST /api/admin/storage/cleanup` | remove orphaned files (older than a day) | `org.admin` |
| `GET /api/public/galleries/:slug` | published gallery, only public photos, signed links | anyone |
| `GET/POST /api/public/registrations/:slug` | event registration form and submitting it (several participants, deadline, limit → waiting list, own fields, confirmation mail; 10 submissions per address and 10 minutes) | anyone; signed-in parents may pick their children (`person_id`, checked with `app.can_act_for`) |
| `GET /api/push/key`, `POST /api/push/test` | Web Push key, test to own devices | logged in |
| `GET /api/version` | server version (date + iteration + commit) and the database's last migration | `org.admin` (any organization) or platform admins |
| `GET /api/geo/search?q=&lat=&lon=` | address and place suggestions from OpenStreetMap (Photon), cached for a day, 60 per user and minute | logged in |
| `GET /api/mail-templates/builtin`, `POST /api/mail-templates/render` | the built-in MJML template and its placeholders; a template rendered with a sample text (editor preview, error lines) | `mails.write`, `mails.approve` or `org.admin` |

Settings in `.env`: `SMTP_*` and `MAIL_DRY_RUN` (true = recipients are worked out, nothing is sent),
`AUTHENTIK_URL`/`AUTHENTIK_API_TOKEN` (written by `provision`), `VAPID_*` (Web Push). Tests:
`cd api && npm ci && npm test`.

**Authentik service account `sms-platform-dev`** (created by `provision`, role "SMS Plattform", rebuilt on
every run): view users, create invitations, view/withdraw its own invitations, change the members of
the SMS role groups, view the invitation flow. Nothing else: it can't create or edit users, so it
can't put anyone into other groups (Authentik only guards superuser groups). New logins come from
the Authentik flow `sms-dev-invitation` (blueprint `authentik/blueprints/sms-dev-invitation-flow.yaml`): the invited
person sets a password, Authentik creates the user (internal, no approval needed);
`sync_my_account()` links the login to the invited person on the first sign-in. Platform admins
are Authentik superusers (claim `sms.admin` from `is_superuser`).

**Web Push:** VAPID keys in `.env`; subscriptions in `push_subscriptions` (each login sees only its
own); events come from the database through `pg_notify('sms_notify', …)` (see Hooks and notifications below), sms-api
sends and deletes subscriptions the push service reports gone.

**Photos:** see `../docs/media-and-faces.md` (publishing rule, face recognition and S3 plans).

**Google Calendar copy** (#8, migration 0104, `api/src/calendar-sync.js`, `api/src/gcal.js`, `api/src/routes/googlecalendar.js`): one way, SMS → Google.
An organization uploads a Google service account key (Verwaltung → Organisation → Kalender; encrypted with `SETTINGS_KEY`, place
`google-calendar|<org>`, table `google_calendar_settings`, closed to logins); each calendar names its `google_calendar_id` (shared with the
service account, "Änderungen an Terminen vornehmen") and `google_details` (place, description, groups, links; off = title and time only).
Triggers on events, event_groups and calendars send `pg_notify('sms_calendar_sync', org)`; sms-api runs 5 s later and every 15 minutes:
insert, update (by a hash of what was sent), move, remove (`google_calendar_links`, no foreign key so deleted events still go), status per
calendar in `google_calendar_status`. Past events are copied too; unlinking a calendar only forgets the links (the copies stay). Import of
earlier Google calendars (#58, `api/src/calendar-import.js`, `POST /api/admin/google-calendar/import`, preview without `apply`): singleEvents,
`external_ref` `gcal:<hash of the calendar>:<event id>`, inserted as the user (events.write), the SMS's own copies are skipped. No Google library: JWT (RS256) → token →
Calendar REST v3; `GOOGLE_TOKEN_URL` / `GOOGLE_CALENDAR_API` override the endpoints. `provision` keeps a Google id set in the app.

**Event registration** (migration 0013): a calendar allows it (`calendars.registration_enabled`, in the
app under Verwaltung → Organisation → Kalender), an event switches it on (`events.registration*`:
deadline, fee per person, limit, notes, own fields) and gets a link `/anmeldung/<registration_slug>`.
A submission (`registration_submissions`: the contact) holds the participants (`event_registrations`,
status registered/cancelled, paid; no waiting list and no limit since #163). Organizers are calendar editors (`events.write`) and the
leaders of the event's groups; parents see and, until the deadline, cancel their own.
`registration_to_member(id)` (`persons.write`) turns a participant into an applicant, with the contact
as guardian in a household that siblings from the same submission share. A child who is a member
already (same name and birthday) is linked instead of created again, together with their other
registrations. After the event organizers record who took part (`event_registrations.attended`).

**Auszeichnungen** (formerly Halstücher; migration 0016, 0047: `award_tracks.kind` halstuch|nadel, `award_stages.years`; tracks added in the app survive applying the configuration): an organization configures tracks (`award_tracks`: a neckerchief
color) with stages (`award_stages`: a badge color), in `sms.config.yaml` under `awards` or in the
app (Verwaltung → Organisation → Halstücher). `person_awards` holds who got which stage when, and at
which event; leaders of the person's groups and `awards.write` award (member page, or several at
once on an event's page). A stage somebody holds can't be deleted. Only events with `events.awards_enabled` (switch
"Halstücher werden bei diesem Termin verliehen" in the event dialog, future and past events, migration 0033) show the
Halstücher card and are offered when awarding on the member page.

**Attendance without registration** (migration 0016, `event_attendance`): on a past event without
registration the organizers (`registrations.write`, the event's group leaders) tick the members of
the event's groups (with subgroups) and guests. Since migration 0033 only leaders read it: the leaders of the person's or the event's groups
(`app.leads_event`) and `attendance.read` (Stammesführung, Führungsrunde; Administration has `all`). Ticking needs reading too
(`registrations.write` alone, e.g. the Kassenwart, reads and writes nothing). Members and families don't see whether or how
often they came.

**People on photos** (migration 0017): `faces.write` tags who is on a photo (tagging page
`/fotos/<id>/personen`: draw a box and pick the person, or tag without a box; unknown people block
publishing, unrecognizable ones don't; suggestions from the gallery and the event's people;
keyboard shortcuts). `faces_status` is derived from the tags and the people's photo consent and
can't be set by hand; `set_faces_checked(photos, checked)` finishes photos; `taggable_persons(org)`
lists who can be tagged (name, photo, consent). Tags are visible to `faces.read`, gallery managers
and the tagged person's family. The public gallery API is cached 60 s, so a withdrawn consent takes
effect within a minute.

**Change history** (migration 0018): triggers (`app.audit()`) log every change to persons, person details,
emergency contacts, household and group memberships, households, events, galleries, photos and tags into
`audit_log`, field by field (old/new, who, when; `custom.<key>`/`data.<key>` per inner key). The table has no
policies: read it through `audit_entries(subject_type, subject_id)`, which checks access (members:
`can_read_person`, health/bank sections only for those who may read them; events: `events.write` or
registration managers; photos and galleries: `galleries.write` or `faces.read`) and adds the editor's name
(`System` for imports and provisioning). Deleting a subject deletes its log. Shown in `ChangeHistoryDialog`
(button `mdi-history` on the member page, event page, gallery page and in the lightbox). Not the same as
`person_history` ("Verlauf").

**Event cover** (migration 0019): `events.cover_photo_id` points at a photo of the event's gallery (an uploaded
cover is stored there too, so tagging and photo consent apply); `cover_path`/`cover_thumb_path` are copies kept
by a trigger for lists, `cover_focus_y` is the vertical crop. `app.cover_is_public(event)` is true when the photo is
approved and finished/consented (the gallery doesn't have to be published); the public registration API
(`GET /api/public/registrations/:slug`) returns `cover: { url, focus_y }` only then. Set from the event page
(`EventCoverDialog`: upload, choose from the gallery, adjust, remove) or the gallery page ("Als Titelbild des
Termins"); needs `events.write`. Shown on the event page, in the calendar list, on the home page and on the
public registration page.

**Fahrtenbericht** (migration 0020): `events.report_html` (+ author person or free name, `report_public`,
`report_updated_at`), written through `save_event_report()` by `events.write` and the leaders of the event's groups
(no general right to change events needed). Shown in `EventReport` on the event page (cleaned in the browser with
DOMPurify, editor tags only; draft kept in localStorage) and on the public gallery page when `report_public`
(the API cleans it with `richTextToHtml`; author as "Anna B."). Without a report there is no card: writers get a button
"Fahrtenbericht schreiben" (event page title, Chronik entry); the photos follow right after the report.

**Photo metadata and Chronik** (migrations 0021, 0022): photos store the capture time and where it came from
(`taken_at_source`: exif/file/manual), camera, original file name and the photographer (member or free name);
the browser reads EXIF with exifr (`photoMeta`, incl. UTC offset) and the upload dialog asks who took the photos.
`shift_photo_times(photos, minutes)` corrects a camera clock. `account_names(ids)` gives uploader names.
**Attendance of recurring events:** `event_attendance` (migration 0016) is ticked from the day of the event on (card on the event page);
`/kalender/reihe/<series>/anwesenheit` shows the members of the series' groups against its last dates (leaders of those groups and
`registrations.write`); the home page shows leaders today's events of their groups; the member page counts attendance per kind of event
this year (visible to the family and leaders by the table's RLS).

**Image sizes** (migration 0029, `src/utils/images.ts`, `deploy/api/src/thumbs.js`): the browser stores an avatar at 512 px plus
`<id>-sm.jpg` at 128 px (used for everything up to 64 px, i.e. lists and chips), and a gallery photo at 2048 px plus
`-thumb.jpg` (480 px, `thumbnail_path`) and `-md.jpg` (1024 px, the photo wall). The copies follow the original by name; the storage
overview counts them as in use (`app.referenced_objects`). Uploads from before that get their copies from sms-api:
`POST /api/admin/storage/thumbnails` (button "Fehlende Vorschaubilder erzeugen" in Verwaltung → Dateien, 100 per call, `sharp`). Pages fall
back to the original while a copy is missing.

**Videos in galleries** (#4, migration 0106, `src/utils/videos.ts`, `src/utils/tus.ts`): a video is a row of `gallery_photos` with
`kind = 'video'`, `mime_type` (video/mp4, video/quicktime, video/webm) and `duration`, so review, tagging, photo consent, `app.photo_is_public`,
the history, covers and the storage overview/cleanup treat it like a photo. `path` is the file as recorded (`<id>.mp4|.mov|.webm`, no
transcoding, up to 500 MB: bucket `gallery` and `FILE_SIZE_LIMIT`), `thumbnail_path` (`-thumb.jpg`, 480 px) and `-md.jpg` (1024 px,
`app.gallery_medium()`) are poster frames drawn by the browser from the frame at 0.5 s (a neutral poster when the browser can't decode the
video, e.g. HEVC). Capture time and length come from the `mvhd` box of the MP4/MOV (read in the browser; `moov` may sit at the end, only box
headers and a few KB are read), else the file date. The file goes through Storage's **resumable endpoint** (tus 1.0,
`/storage/v1/upload/resumable`, 6 MB chunks, a fresh access token per request): a broken connection waits (1 s … 60 s, back at once when the
browser is online again) and continues from the offset the server reports; the upload address is kept in `localStorage` per file, so picking
the same file again after a reload uploads only the rest. Storage needs `TUS_URL_EXPIRY_MS` (a day) and, behind the gateway,
`AWS_REQUEST_CHECKSUM_CALCULATION=WHEN_REQUIRED` (compose.yaml; without it the parts fail with 411 from rclone). People are tagged on the
poster frame; an event cover from a video shows its poster. Videos play in the lightbox (also the public gallery, whose API adds `kind`,
`duration`, `poster_url`) with range requests (tested: 206 from the file backend and through the gateway with the local target).

**Media overview** (migration 0030, permission `media.read` for Administration and Stammesführung, page Verwaltung → Medien): read-only tree
of the Storage buckets with the files' upload time, uploader, size, smaller copies and what uses them (`public.media_list`,
`media_buckets`; files nothing refers to are marked orphaned). The storage location (`STORAGE_BACKEND`: local disk, or S3 /
the gateway's target: local, s3, nextcloud, gdrive) comes from `GET /api/admin/storage/info`.

**Logins managed in the app** (migration 0031; sms-api `routes/admin.js`; Verwaltung → Zugänge & Rollen): a table (search,
filters for role and status, columns to switch on and off, remembered per browser; a row expands to its details). Approve or reject
self-registrations (leaving the Authentik group "Pending Approval"), block/unblock a login in this organization (`login_blocks`,
honored by `my_roles`/`my_person_ids`, so even a still valid token sees nothing at once), sign out everywhere, reset second factors.
These actions land in `login_log` (read with `login_history()`, and in the activity log). The service account `sms-platform-dev` has only
session and device permissions besides viewing users: **no** `change_user`/`reset_user_password` (global in Authentik, a leaked
token could take over a superuser), so name/e-mail/password and deactivating or deleting a login stay in Authentik. sms-api refuses
superusers, service accounts, `akadmin`, the caller, and logins outside the organization (not linked, no role, not pending).
`platform.authentik.managed_groups` in `sms.config.yaml` marks further Authentik groups the app may fill.

**Mein Konto** (migration 0032, `/konto`, `routes/account.js`): the login's own page. Notification choices per login
(`account_preferences`: `push` master switch, per kind `push:<kind>` / `mail:<kind>`, see Hooks and notifications) and the newsletter opt-out
(`mail_optouts`, per address: the login's, its persons' and households'; `app.mail_recipient_rows` skips them). Name/e-mail, password and
second factors link to Authentik's own flows (`next=` back to `/konto`); `POST /api/account/sessions/end` signs out everywhere.

**Calendars and groups** (migrations 0027/0028): a calendar is assigned to any number of groups (`calendar_groups`; groups no
longer have a calendar column). `calendars.visibility` is `all` or `groups` (`app.can_see_calendar()`); the RLS of events,
calendars, galleries and gallery_photos follow it. `sms.config.yaml`: `visibility` on a calendar, `calendar: <key>` on a group of the
initial tree (also still accepted by the import). New events take over the groups of their calendar.

**Color palette** (migration 0033, `organization_colors`, Verwaltung → Organisation → Farben): every color has a light and an
optional dark value (without one the app lightens it, `src/utils/colors.ts`). The app registers each as a Vuetify theme color
`pal-<key>` in both themes, so color fields (`ColorField.vue`: roles, group kinds, groups, Halstücher, calendars) store that name and
every chip, icon and `text-`/`bg-` class follows light and dark mode. `sms.config.yaml` may list `colors:` (`{key, name, light, dark}`;
`provision` upserts them and keeps colors added in the app) and reference them as `pal-<key>`. Migration 0033 seeded the formerly
used Vuetify colors and converted stored values; other Vuetify names still work but aren't offered.

**Activity log** (migration 0033, `activity_log`, Verwaltung → Protokoll, permission `log.read` = Administration): the trigger
`app.log_activity()` on all organization tables records who (`auth.uid()`, or `claims.actor` when sms-api acts for a login), how
(`app`/`server`/`system`), what (insert/update/delete with old/new values, a readable label and links to person/event/gallery).
sms-api adds named actions with `app.log_event()` (`db.logEvent`: role changes, login link/invite/unlink, mail sending, file cleanup,
thumbnails); `login_log` and sign-ins (`log_sign_in()`, once after the OIDC callback) are part of `activity_entries()` (filters, search,
paging on the server). Entries older than a year are deleted on sign-ins. Values of encrypted data (health, bank, diet/allergies/answers)
are never logged, only that they changed (migration 0035).
Maintenance that must not show up sets `app.skip_activity = 'on'` for its session (the e2e cleanup does).

**Data protection** (migration 0035, details in [`docs/privacy.md`](../docs/privacy.md)): health and bank data, diet/allergies/answers of
registrations and SEPA files are encrypted by sms-api (`src/vault.js`, AES-256-GCM, key `DATA_KEY` in `.env`, never in the database);
check constraints refuse clear text. Reads and writes go through `/api/sensitive/*` (as the user, so RLS decides; logged), exports
through `/api/privacy/*`. After deploying sms-api with a new key or on an installation from before 0035: `python3 sms-admin.py seal`
(encrypts what is left, validates the constraints, rewrites the tables). Verwaltung → Datenschutz: status, privacy notice and imprint
links, retention periods, deleting what is due (`retention_overview`, `apply_retention`; sms-api runs it nightly when `auto` is on).
Map tiles come through sms-api (`/api/public/tiles/...`). **Keep a copy of `DATA_KEY` outside the server.**

**Mail server per organization** (migration 0034, `mail_settings`, Verwaltung → Organisation → Mail, org.admin): SMTP host,
port, security (STARTTLS/SSL/none), login, reply-to, test mode, plus the senders (`settings.mail_senders`). Only sms-api reads the table
(`routes/mailsettings.js`, no RLS policies); the password is encrypted with AES-256-GCM (`src/secrets.js`, key `SETTINGS_KEY` in `.env`,
created by `generate-env.py`), never returned, never logged ("Verbindung prüfen", "Testmail an mich"). `src/mailers.js` picks the
organization's mailer for newsletters, invitations and registration mails; without own settings the `.env` SMTP_*/MAIL_DRY_RUN are
the fallback. Rotating `SETTINGS_KEY` makes stored passwords unreadable (the page asks to enter them again).

**Finanzen (Kassenwart)** (migration 0034, `/finanzen`, `fees.read`/`fees.write`): `fee_years` (amount for 12 months, Verwendungszweck),
`fee_entries` (months 0–12 per member and year, optional own amount; "Alle ohne Eintrag übernehmen" takes the months from joining and
leaving: left in October = 9). The creditor data (name, IBAN, BIC, Gläubiger-ID) are on the bank account the money is collected onto
(`ledger_accounts.creditor_*`, Kassenbuch → Konten, since migration 0103 / #53; `fee_settings` is unused and was copied there); a run
stores that account (`sepa_runs.account_id`, used when it is booked), and `public.sepa_creditors(org)` lists the accounts for `fees.read`.
"Lastschrift erstellen" calls
`POST /api/finance/sepa` (fees.write and bank.read; data read as the user): `deploy/api/sepa/sepa_build.py` (adapted from the
`sepa-tool` repository: IBAN/BIC/creditor checks, German transliteration, python-sepaxml 2.7 with XSD validation, pain.008.001.08
by default) builds the XML; members without complete bank data (person_details section `bank`: account_holder, iban, bic,
mandate_ref, mandate_date) are skipped and listed. `sepa_runs` keeps every file (download again; "Zurücknehmen" opens its fees again).
The sms-api image therefore contains python3 + lxml.
Event debit (#77): `GET /api/finance/event-debit/preview` and `POST /api/finance/event-debit` (fees.write + bank.read, registration closed, event with fee) build a SEPA file for the registered, unpaid members; the run is stored with `event_id`, `event_debits` keeps person ids and amounts, the registrations become paid; undoing the run (Finanzen → Lastschriften) makes them unpaid again (the database clears method and date of an unpaid registration).

Event payments (#157, migration 0054): `event_registrations.payment_method` (`sepa|transfer|cash`, null = unknown for older ticks), `paid_on`, `payment_note`; the dialog "Zahlungen" on the event (`EventPayments.vue`, `registrations.write` or group leaders, others read only) edits rows in place or several at once; an event debit sets `sepa` and the collection date. A payment is always the full fee, deviations go into the note.

**Hooks and notifications** (migrations 0045, 0105; #73, #63; Verwaltung → Benachrichtigungen, `org.admin`). One path for everything a login
is told about:
1. **Something happens.** Tables announce events through `app.hook_announce(org, area, event, key, ref, title, detail, created_by, always)` →
   `pg_notify('sms_notify', {type: 'hook', …})`, but only when `app.hook_wanted()` says someone listens (an enabled hook, or `always` for events
   with standard recipients) and never during maintenance (`app.skip_activity`) or outside a request (imports, migrations). Older announcements
   (`ledger_pending`, `ledger_decided`, `ledger_claim`, `feed_post`) stay; `handleNotification` in `push.js` maps them onto the catalog. New
   self-registrations come from `notifyRegistrations` (Authentik group, every 2 minutes) as the installation-wide event `zugaenge.registered`.
2. **The catalog** `public.hook_events` (area, event, labels, notification `title`, `gate` permission, `check_table`, `path` with `{ref}`,
   `batch`) lists every event; the app builds the hook dialog from it, sms-api takes titles and links from it. `hooks` (recipients = creator /
   actor / role keys, note, enabled) references it; it has no channel any more.
3. **Who** (`dispatch` in `src/hooks.js`): first the standard recipients sms-api always tells, with their own text (approvers of a pending mail,
   booking or claim, the claimant, feed subscribers, approvers of registrations); then the recipients of all enabled hooks of the event, each
   only once and never the actor. A hook recipient must be allowed to see the object: while the row exists, sms-api reads it in `check_table`
   as that login (claims with the login's roles from Authentik, row-level security decides); a deleted row or an event without a row falls back
   to the `gate` permission (`app.can`). Several hooks naming one login = one notification with all notes. Batched events (`fotos.photos_added`,
   `anwesenheit.recorded`) become one notification per gallery/event and minute.
4. **How** (`deliver` in `src/push.js`): exactly one row in `notifications` per login (the bell), then push and/or mail by the login's own
   choice for the kind (`account_preferences` `push:<kind>`, `mail:<kind>`; master switch `push`; defaults `DEFAULTS` in `push.js` =
   `src/utils/notificationKinds.ts`: push on for all, mail on for `tasks`, `personal`, `hooks`, off for `feed`, `announcement`). Kinds: `tasks`
   (approvals, registrations), `personal` (own claim/booking/feedback), `hooks`, `feed`, `announcement`; other kinds (the push test) only push.
   Mails use the organization's first sender and mail server (installation-wide events: the first organization with a sender) and link to
   `/konto`. The announcement push button and the ticket answer use the same `deliver` (kinds `announcement`, `personal`).

Events (area: events): Fundsachen (created, updated, claimed, archived, deleted, owner_reported), Termine (created, updated = title/time/place/
description, deleted; single events only, not the dates of a series), Anmeldungen (registered, cancelled, paid), Zugänge (registered,
invitation_accepted, blocked), Rundmails (pending, approved, rejected, sent, failed), Kassenbuch (pending, approved, rejected), Auslagen
(submitted, checked, approved, rejected, paid), Lastschriften (created, deleted), Fotos (gallery_created, photos_added, published,
gallery_deleted), Live-Feed (posted), Feedback (created, status), Ankündigungen (created), Dokumente (uploaded, deleted, clearance), Mitglieder
(created, updated, status, deleted), Gruppen (joined, left), Anwesenheit (recorded), Auszeichnungen (awarded). Deliberately left out: health
data, emergency contacts, bank data and incident notes (sealed, need-to-know), signatures, photo face tags, sign-ins, configuration (roles,
calendars, templates, hooks; the activity log covers them), bulk rows without a useful single message (fee entries, ledger bookings from
statement imports), and time-based events (deadlines, clearance reviews) that need a scheduler. Texts never carry more than an object's name,
a person's first name and initial, a group, a status or a sum. New event = a row in the catalog + a trigger calling `app.hook_announce()`.
`POST /api/admin/hooks/:id/test?org=` runs one hook with a made-up event without an object (the caller counts; the gate decides) and returns
`{ recipients, pushed, mailed }`.

**Announcements** (migration 0046, #74, start page): `announcements` (title, rich text `body_html`, `links` max 5 as `[{label, url}]`, optional `event_id`, `visible_from`/`visible_until`) and
`announcement_groups` (none = everybody). Permission `announcements.write` (in `sms.config.yaml`: Stammesführung, Führungsrunde; Administration has `all`; the beta's file is changed when it is updated;
then `provision`). Visibility `app.announcement_visible(row, audience)`: members see current ones for their audience (`app.my_audience_groups()` as for events: groups and parents of
groups, families, leaders), writers see all. The trigger `app.check_announcement_links()` allows only http(s) or internal paths (no `javascript:`, no `//host`). The app sanitizes the text
(`safeHtml`). `Announcements.vue` on the start page; the event dialog's switch opens the layout's `AnnouncementDialog` prefilled (`composables/announcement.ts`, `utils/announcements.ts`).

**Member lists** (migrations 0034, 0036, `member_lists`, Mitglieder → Listen, `/mitglieder/listen`): a list is only a saved choice and order
of columns of the member table (person, groups, household and parents, emergency contacts, health and bank fields, Halstuch); no
sources, filters or templates (0036 removed them, and the permission `lists.templates`). On Mitglieder the selector "Ansicht" shows the
table with a list's columns (remembered per browser). Rows are read with the viewer's own access (`src/utils/listData.ts`), so a leader
sees health data only of their groups. Export as PDF (jsPDF + autotable), Excel (write-excel-file) and CSV, all in the browser. Lists
belong to their creator (shared = visible to everyone who may use lists). Leaders may always use lists, roles need `lists.write`.

**Push for new registrations** (migration 0039, `registration_notices`): sms-api looks at the Authentik group "Pending Approval" every 2 minutes
(`notifyRegistrations` in `src/push.js`); each new self-registration goes as a notification "Neue Registrierung" (kind `tasks`, opens Zugänge → Freischaltungen) to the members of
roles with `org.admin`/`persons.write`/`all` and to Authentik's administrators (read through the user list), plus the hooks for `zugaenge.registered`. The first run after the migration only
records who is waiting. The login's own choices (Mein Konto) apply. Logins without a member or household are marked "kein Mitglied" in Zugänge and
have a filter.

**Registration prefill** (migration 0038, `event_invited_family(event)`): for a signed-in family `GET /api/public/registrations/:slug` returns `suggested`, the
members it acts for who belong to one of the event's groups or a subgroup and are not registered yet; the page fills their forms in (name,
birthday, decrypted health data). Events without groups prefill nobody.

**Logins and households** (migration 0037, `household_logins`): a login is linked to a member (`persons.account_id`) or to a household; a household
login acts for the household's **children** (`app.actable_person_ids()`), not for its adults, until it is blocked. Written by sms-api only
(`POST/DELETE /api/admin/households/:id/logins`, `persons.write`; the login must exist, e.g. invited or registered; linking grants app access like
approving does); shown in Verwaltung → Zugänge (login details → Haushalte) and in "Mein Konto" ("Ich verwalte": the persons with their groups).

**Files** (Verwaltung → Dateien, one page with the tabs Übersicht — `storage_overview()`, cleanup, thumbnails — and Alle Dateien, the folder browser): `/verwaltung/medien` redirects there.

**Chronik** (`/fotos`, "Chronik & Fotos"): `calendars.in_chronik` is the default for a calendar's events,
`events.in_chronik` (null = follow the calendar) overrides it; `app.event_in_chronik()`; `chronik(org, year)` and
`chronik_years(org)` feed the overview (month list, filters, tiles); `chronik_mottos` holds a motto per year
(`galleries.write`). The gallery page is the entry: event header, report, photo wall (justified rows) or grid,
previous/next entry. Switch the weekly meeting calendars off (Admin → Organisation → Kalender).

**A member's photo page** (migration 0023, `/mitglieder/<id>/fotos`): `person_photos(person)` lists the photos
the member is tagged on (never blocked ones). It is `security invoker`, so the tag rules decide: the family,
`faces.read` and gallery managers see them, everybody else gets an empty list. A chip next to the member's labels
("3 Fotos"), the photo card on the member page and "Mein Verlauf" link to it; whoever may edit the person can
give or withdraw the photo consent there.

**Live feed** (migrations 0024-0026, `/termine/<id>/feed`): `events.feed_enabled` (off by default, switch in the event dialog).
`event_posts` (text, photos = gallery photos of the event with `post_id`, pinned, `like_count` kept by a trigger,
`author_name` for readers who can't read the author), `post_likes` (everybody sees only their own; writers see names
through `post_likers()`), `feed_subscriptions`. Written by the new permission `feed.write` (Administration,
Stammesführung, Führungsrunde). Read by the audience only: participants (registered, or in the event's groups and
subgroups) and their guardians (`app.in_feed_audience()`), plus writers; `my_feeds()` lists the feeds a login may read,
so nobody else even sees that one exists. Enabling the feed (and every new registration afterwards) subscribes the
families to push; sms-api sends `feed_post` notifications (kind `feed`) to the subscribers except the author (`handleNotification`
in `push.js`), plus the hooks for `feed.posted`. The photos of a post also appear in the event's gallery, which all members see.

**Mein Verlauf** (`/verlauf`): every member sees their own way (and their children's): Halstücher,
events taken part in (registration or attendance), groups, households.

**History and moving out** (migration 0014): triggers write `person_history` (groups and households
joined/left, function and role changes, status, login linked/unlinked; names are copied, so the
entries survive a deleted group). `make_independent(person, keep_address, guardians_as_contacts)`
(`persons.write`) gives a child an own household as adult, by default with the family's address and
the guardians as emergency contacts, and ends the child memberships. The person record stays the
same, so groups, registrations, photos and history stay with them; the parents lose access.

**Places:** `events.location_lat/lon` and `households.lat/lon` (WGS84). Changing the address text
without new coordinates clears them (trigger). Suggestions come from Photon
(`photon.komoot.io`, set `GEOCODER_URL` for an own instance), maps from the OpenStreetMap tile
servers (light use with attribution is within their usage policy; for heavy use run an own tile
server). `organizations.settings.home` (Verwaltung → Organisation → Heimatort) centers searches.

**Mail templates** (MJML, `mail_templates`): written and managed under Verwaltung → Mailvorlagen
(`mails.approve` or `org.admin`; mail writers can read them). Placeholders `{{inhalt}}` (the mail's
HTML), `{{betreff}}`, `{{organisation}}`, `{{farbe}}`, `{{logo}}`, `{{app}}`, `{{absender}}`,
`{{datum}}`, `{{jahr}}`. A mail uses its own template (`mails.template_id`), else the organization's
default, else the built-in one; registration confirmations and invitations use the default too.

### Authentik flows in the app (#97)

`src/flows.js` + `routes/flows.js` run Authentik's flow executor on the server, with an Authentik session of its own (cookie jar in memory) per run; the browser only
sees the challenges. Routes: `POST /api/account/security` (own login: asks for password/second factor, then "unlocked" for 10 minutes), `…/:id/step`,
`…/:id/flow` (`profile|password|totp|static`), `…/:id/devices` (list/delete second factors), and public `POST /api/public/flows` (`registration|recovery|invitation`) with
`…/:id/step`. Throttled (public: 15 starts per address per 10 min; own login: 10 per 10 min). Invitation links point to `<PUBLIC_URL>/einladung/<token>`.
Security keys are not possible in the app (the browser binds WebAuthn to Authentik's address). Plan and limits: `docs/plans/2026-10-authentik-flows/README.md`.

## Speicher: wo die Dateien liegen

Photos, avatars and attachments live in **one storage** that the app lets an administrator choose: Verwaltung → Organisation → **Speicher**
(this server, S3, Nextcloud/WebDAV, Google Drive). Storage (Supabase) always talks S3 to the `gateway` service (rclone); sms-api tells the
gateway what is behind it through its remote control API (`src/gateway.js`, `src/storage-target.js`, `src/routes/storage.js`). Access rules,
signed links and the app stay as they are.

- **Setting up the gateway** (once per installation): `deploy/storage-gateway.sh migrate` copies the files of Storage's own volume into the
  gateway's (`gateway-data`, the default target "Dieser Server"), sets `STORAGE_BACKEND=s3`, `STORAGE_S3_ENDPOINT=http://gateway:9000`,
  `GATEWAY_URL` and `COMPOSE_PROFILES=gateway` in `.env`, restarts and checks a sample. `rollback` goes back (only while the files are on this
  server); the old volume `storage-data` stays until deleted by hand. Until then the tab only explains this ("legacy" mode, `STORAGE_BACKEND=file`).
- **Credentials** (S3 keys, Nextcloud password, Google service account) are stored encrypted with `SETTINGS_KEY` in `storage_target` (one row; no
  policy, only sms-api reads it) and passed to the gateway over the stack's internal network; the gateway keeps them in memory (tmpfs config).
  The gateway forgets what it serves when it restarts: sms-api checks every minute and applies the stored target again.
- **Changing the storage** is a guided move: connection test (writes and deletes a folder), copy of everything in the background with progress
  (`sync/copy`, uploads keep working), then "Prüfen und umschalten": copy what is new, compare file count and size, switch the gateway, make the new
  target the current one. The old storage is never deleted. Local, S3 and WebDAV are covered by e2e `31-storage-target` with stand-in servers;
  **Google Drive uses the same rclone backend but has not been tried against a real Shared Drive yet.**
- **Google Drive:** a Google Cloud project with the Drive API, a **service account** with a JSON key, a **Shared Drive** with the service account as
  member (role Content manager); its ID is the last part of the Drive address. Enter ID and the JSON key in the app.
- **S3:** any S3 server (empty address = Amazon S3), bucket (optionally with a folder), access key and secret. **Nextcloud/WebDAV:** the WebDAV address
  of the account (`…/remote.php/dav/files/USER/`), user and an app password; "Anderer WebDAV-Server" for servers without Nextcloud's checksums.
- Known limits of the gateway (rclone's S3 server): copy/move of objects through Storage fails (the app never copies or moves files), and the
  content type isn't kept. Caddy therefore sets it from the file extension for downloads (`/storage/v1/*`: jpg, png, webp, gif, pdf, txt, mp4,
  mov, webm; never HTML/SVG). Range requests work with the local target (checked for videos, #4); with Google Drive the whole file loads
  first. Resumable uploads need `AWS_REQUEST_CHECKSUM_CALCULATION=WHEN_REQUIRED` on Storage (set in compose.yaml). A local cache (2 GB, a week)
  keeps recently used files close.
- The Backrest plans cover the local gateway volume only if it is mounted into Backrest (as `storage-data` was); files on S3/Nextcloud/Drive are
  that service's business (versions, trash).

## Documentation (#44)

`docs/mkdocs.yml` + `docs/seiten/` (Material for MkDocs, German). The sms-api image carries the handbook of its version (Dockerfile stage
`handbook`, `--strict`: broken links fail the image build) and the templates `docs/impressum.html` / `docs/datenschutz.html`.

**Publishing from the app (#97):** Verwaltung → Datenschutz → „Dokumentation veröffentlichen“ (org.admin; with several organizations only
platform admins) copies the handbook plus imprint and privacy notice, filled with the details entered on the same page (#96,
`organizations.settings.legal`, `api/src/legal.js`), into `<folder>/builds/<UTC time>/` and switches `<folder>/current` to it (three kept).
Set up per installation in `.env`: `DOCS_PUBLISH_URL` (public address, shown in the app and used in the pages) and `DOCS_PUBLISH_DIR`
(host folder mounted at `/var/lib/sms-docs`, writable for uid 1000); without `DOCS_PUBLISH_URL` the card only explains this. Preview without
publishing: `/api/public/legal/<org slug>/impressum.html`.

**By hand:** `build-docs.sh <web root>` builds the handbook in a container into the same layout and keeps the filled pages of the live build
(moves the old layout `<web root>` → `<web root>.builds/<time>` over on first use). On this host the web root is
`/opt/stacks/caddy/site/sms-docs`, served by Caddy as `docs.sms.stamm-silberfuechse.de` (`root /srv/sms-docs/current`); dev publishes to
`caddy/site/sms-dev-docs`, served at `dev.sms.stamm-silberfuechse.de/doku-vorschau/` for tests.

## Versions

The version is `<year>.<month>.<day>+<iteration of the day>`, e.g. `2026.10.22+3`: the date of the commit (Europe/Berlin, no leading
zeros) and the number of commits of that day (first-parent history, i.e. merged pull requests) up to it. `scripts/version.sh [ref]` computes it,
so app and server built from one commit always agree, whoever builds. The commit (and "-dirty" for uncommitted changes) is shown next to it.
`build-frontend.sh` stamps the app, `build-api.sh` the server (`docker compose up -d --build api`
works too, just without the commit); the database's state is its last migration. Einstellungen →
"Über diese Installation" (administration only) shows all three together with the installation's name and stage
(`platform.deployment` in `sms.config.yaml`); `GET /api/version` returns server and database.

## Tests

| Level | Command |
|---|---|
| database (pgTAP, rolled back): access rules, recipients, invitations, photos, registrations, history, templates; `meta.test.sql` checks every table and function (row-level security, nothing for `anon`, `search_path` of security definer functions, views as invoker) | `python3 sms-admin.py test` |
| tokens: another installation's, forged (no signature, changed claims), expired, and the public key at Realtime are refused | `python3 check-tokens.py` |
| app units (Vitest) | `yarn test` |
| sms-api units (node --test) | `cd api && npm ci && npm test` |
| browser, end to end against this installation | `AUTHENTIK_ADMIN_TOKEN=… ../e2e/run.sh` (see `../e2e/README.md`) |

## Organizations, roles, persons

- **Multi-organization:** every table has `organization_id`; relations use composite foreign keys
  `(organization_id, id)`, so nothing can point into another organization, not even by mistake.
- **Roles live in Authentik.** Each role is an Authentik group with the attribute
  `{"sms": {"org": "<slug>", "role": "<key>"}}` (names don't matter, renaming is safe); the platform
  admin group has `{"sms": {"admin": true}}`. The `supabase` scope mapping turns a login's groups into
  the claim `"sms": {"admin": false, "roles": {"<slug>": ["<key>", …]}}`, and RLS reads it from the
  token (`app.my_roles()`, `app.can(org, permission)`). A login can hold any number of roles. Role
  changes take effect with the next token (≤ 10 minutes).
- **What a role may do** is stored in `public.roles.permissions` (from the config, editable as a
  read/write table under Verwaltung → Organisation → Rollen). The permissions are fixed in code
  (`app.permission_keys()`, migration 0015), per area read and write; write includes read
  (`app.expand_permissions()`, used by `app.can()` and `me()`), `mails.approve` includes `mails.read`:

  | Area | Permissions |
  |---|---|
  | members (records, households, logins) | `persons.read`, `persons.write` |
  | health data, emergency contacts | `health.read`, `health.write` |
  | bank details | `bank.read`, `bank.write` |
  | all group memberships | `groups.read`, `groups.write` |
  | registrations, attendance | `registrations.read`, `registrations.write` |
  | Halstücher | `awards.read`, `awards.write` |
  | people on photos (decides publishing) | `faces.read`, `faces.write` |
  | newsletters | `mails.read`, `mails.write`, `mails.approve` |
  | calendar, photo review, lost and found (all members read them) | `events.write`, `galleries.write`, `fundsachen.write` |
  | organization settings, roles, fields, calendars, Halstücher, mail templates | `org.admin` |
  | everything | `all` |
- **Logins vs. persons:** `accounts` mirrors Authentik users (`sync_my_account()` after sign-in);
  `persons` are member records, linked to their own login via `account_id`. Households have any
  number of guardians; a guardian acts for the household's children (`app.actable_person_ids()`).
  A child gets its own login later by setting its `account_id`, nothing else changes.
- **Group leaders need no role:** leading a group (`group_memberships.function = 'leader'`) lets you
  see its members (and those of subgroups) with health data and emergency contacts, and manage
  plain memberships. Appointing leaders needs `groups.write`.
- **Who sees what:**

  | Data | Visible to |
  |---|---|
  | person (general section, custom fields) | `persons.read`, the person and its guardians, its group leaders |
  | health section, emergency contacts | `health.read`, the person and its guardians, its group leaders |
  | bank section | `bank.read`, the person and its guardians |
  | group memberships | `persons.read`, `groups.read`, the person and its guardians, the group's leaders |
  | registrations, attendance | `registrations.read`, the event's group leaders, the family (own ones) |
  | Halstücher (`person_awards`) | `awards.read`, the person and its guardians, its group leaders |
  | people on photos (`photo_faces`) | `faces.read`, `galleries.write`, the tagged person and its guardians |
  | groups, lost and found | everyone in the organization (a role, an own person or a child there) |
  | events, calendars (and galleries/photos of events) | everyone, except calendars with visibility `groups`: only the assigned groups (and subgroups), their members' families, leaders, `events.write` and `org.admin` see those |
  | newsletters | `mails.read` |

  Guardians edit their own and their children's data, but member number, status, membership dates
  and login links only change with `persons.write` (trigger). Newsletter status: writers submit,
  approvers approve or reject, only the backend marks them sent.
- **Storage:** private buckets `avatars`, `events`, `fundsachen`, `mail-attachments`; the first folder
  of every object is the organization id, avatars use `<org>/<person>/<file>`.
- `me()` returns everything the SPA needs after sign-in: organizations with settings, roles and
  effective permissions, and the persons the login acts for. `apply_org_config(jsonb)` lets platform
  admins apply an organization's config from the app (the coming setup wizard).
- An example Authentik blueprint with the scope mapping is in `authentik/sms.blueprint.yaml`.

## How the coupling works, and the traps

- **`JWT_JWKS`** holds Authentik's RSA public key *and* our own HS256 key. PostgREST
  (`PGRST_JWT_SECRET`), Realtime (`API_JWT_JWKS`) and Storage (`JWT_JWKS`) all accept that mixed
  set: user tokens are verified with Authentik's key, `ANON_KEY`/`SERVICE_ROLE_KEY` with ours.
- **`db/init/98-authentik-auth.sql` is required.** The `supabase/postgres` image ships legacy
  `auth.uid()`/`auth.role()`/`auth.email()` that only read the old per-claim settings
  (`request.jwt.claim.sub`); current PostgREST/Realtime/Storage set `request.jwt.claims` (one JSON).
  Normally GoTrue's migrations replace them; without GoTrue, `auth.uid()` would silently be NULL and
  every policy would deny everything. `auth.jwt()` doesn't exist at all without it.
- `auth.uid()` **is the Authentik user UUID**: the same id the platform uses to manage that user
  through the Authentik API.
- **`db/init/99-roles.sql`** differs from upstream: no `supabase_functions_admin` (that role only
  exists with the webhooks script, and the missing role aborted the whole first-time init).
- **Realtime cold start:** the replication slot for `postgres_changes` is created with the first
  subscription after a fresh install; changes in the first seconds after that can arrive late.
  Changes made shortly *before* a subscription may be delivered too (they're still in the WAL).
- **Storage objects can't be deleted with SQL** (`storage.protect_delete()`); use the Storage API.

## Verified (2026-10-19)

End-to-end against the dev instance with two real Authentik accounts and `@supabase/supabase-js`
2.118 (`accessToken` option, no Supabase Auth): `auth.uid()` = token `sub`; RLS isolates users;
writing in someone else's name is refused (42501); anonymous sees nothing; a tampered token is
rejected; Realtime subscriptions are accepted with Authentik tokens and RLS-filtered (B never sees
A's rows); Storage folder policies hold for upload and download; signed URLs work.

Step 2 (2026-10-19): `sms-admin.py test` passes 48 access checks (guardians, second guardian,
unrelated members, group leaders, single and combined roles, other organizations, platform admin,
anonymous). End-to-end with two real Authentik logins: role groups arrive as the `sms` claim,
`me()` returns the combined permissions, a role permits exactly what its permissions say, and a
login without roles or persons sees no organization.

Step 3 (2026-10-19): placeholder data for the Silberfüchse imported (165 persons in 56 households,
82 members with numbers, 83 parents without, 2 children in two households, 9 group leaders, 54 events,
18 lost items, 6 newsletters); importing the same file again changes nothing (same counts, member
counter unchanged); a linked login acts for exactly its household's children.

Frontend, first part (2026-10-19): browser test against sms-dev with two real Authentik logins
(20 checks). A parent (no role) lands on the overview after the Authentik login, sees "Meine
Familie" (self first, then the child), the child's health and bank data, edits the child but gets
no membership fields and no member list; logout ends the Authentik session. The Stammesführung sees
the member list (78 current members), search and group-kind filters work, membership fields are
editable, the group tree and a group's members (leaders first) show. No horizontal scrolling or
clipped table at phone width; no console errors from the app.

## Branches

Work happens via issue → branch `<issue number>-<short-name>` (e.g. `14-update-mail-appearance`) → pull request → squash merge into `main`; nothing is pushed to `main` directly. Pictures for issues live on the branch `images` (only pictures, kept forever). Timeline and planned clean-ups: `docs/timeline.md`. The Firebase app of before
the migration is the tag `firebase-final`. An installation is updated with `deploy/update.sh [ref]`, which follows the branch that is checked
out: a clone that still sits on `supabase-migration` (the beta, until it is updated the next time) has to `git switch main` first.

## CI, releases and deployments (GitHub Actions)

**The CI (`ci.yml`) runs on GitHub's own runners** (`ubuntu-24.04`, #15): nothing from a pull request, and no install script of a
dependency, runs on the VPS with real data; dependencies are installed with `--ignore-scripts`, and every action is pinned to a commit
SHA (Dependabot updates them). Only the **manual** workflows `release.yml` and `deploy.yml` use the self-hosted runner (container
`gh-runner-runner-1`, stack `/opt/stacks/gh-runner`, label `sms`, runs as uid 1000 = `jo`, talks to the host's Docker); **no secrets are stored at
GitHub**, the `.env` files stay on the host and only the scripts in `deploy/` touch them. Only the owner may start those two; their inputs reach
the scripts through `env:`, never inside the script text. One job runs at a time (8 GB RAM); the runner has a memory cap of 1 GB, the builds run in
sibling containers. The runner is **started on demand** (`cd /opt/stacks/gh-runner && docker compose up -d`, `docker compose stop` afterwards;
no restart policy), so a release or deploy waits while it is off; the CI does not need it.

| Workflow | Starts | Does |
|---|---|---|
| `ci.yml` | every push and pull request | on a **GitHub runner**: `scripts/check.sh` (ESLint, ruff, type check, Vitest, sms-api tests), then `deploy/test-database.sh` (pgTAP in a throwaway stack `sms-ci`, ports 543xx) |
| `release.yml` | **by hand** | always releases `main`: needs entries under `## Unveröffentlicht` in `CHANGELOG.md`, turns them into the section of the new version in its own commit `Changelog <version>` (**the only direct push to `main`**, by `github-actions[bot]`), checks that commit, tags it `v<year>.<month>.<day>+<n>` and creates the release with the changelog section as notes; deploys nothing |
| `publish.yml` | called by `release.yml`; by hand for an existing tag | on a **GitHub runner** (`ubuntu-24.04`, not the VPS): image `ghcr.io/stamm-silberfuechse/sms-api:<version, + as ->` (+ `latest`, provenance, SBOM), the release package `sms-<version>.tar.gz` + `.sha256` and the installer `sms-update` attached to the release (#5, see below) |
| `deploy.yml` | **by hand** | `deploy/deploy.sh <target> <ref>`: fetch, check out the ref, then that checkout's `deploy/update.sh` (database dump to `~/backups/<project>/`, build, migrate, app, health check) |

**Changelog (#75):** `CHANGELOG.md` (German, newest first, no images, categories Neu/Geändert/Behoben/Entfernt) is shown in the app on `/aenderungen`
(compiled into the build; "Unveröffentlicht" only outside production). Every pull request with a visible change adds a line under `## Unveröffentlicht`.
`scripts/changelog_release.py` (`--check`, `--has`, `--release`, `--notes`; tests in `scripts/test_changelog_release.py`) does the work, `scripts/next-version.sh`
predicts the version of the changelog commit. `deploy/deploy.sh beta REF` refuses a ref without a changelog entry (a tag `v<version>` needs its section,
anything else needs a non-empty "Unveröffentlicht"), checked on the fetched version before anything is switched. Dev is not checked.

Targets of `deploy.yml`: `dev` (`/opt/stacks/sms-dev`, ref optional) and `beta` (`/opt/stacks/sms-beta`, ref required, normally a release tag). **Production**: add
it to the `case` in `deploy/deploy.sh` and to the `options` of `deploy.yml` when it exists. The target's stack has to be running (dev is normally off).

    gh workflow run release.yml                                   # cut a release from main (changelog needed)
    gh workflow run deploy.yml -f target=beta -f ref=v2026.10.23+1  # the beta, only when the user says so
    gh workflow run deploy.yml -f target=dev -f ref=main            # dev

Rolling back = run `deploy.yml` with the previous tag (the dump taken before the update is named in the log; restoring it is described in `update.sh`). A beta that
was updated by the workflow sits on a detached tag (or on `main` when a branch was given); `git fetch --tags` there works with the GitHub credentials of the user.
The runner is registered with `gh api -X POST repos/Stamm-Silberfuechse/sms/actions/runners/registration-token` (first start only, token in
`gh-runner/.env`, emptied afterwards); `docker compose up -d --build` in the stack updates it.

**Release packages (#5).** For installations that run from a release instead of a git checkout. `deploy/release/package.py` assembles the package from the tag's
sources: `compose.yaml` with sms-api as the pinned image (`name:tag@sha256:…`, the `build:` block removed), `db/`, the built app (`app/`, no `config.json`), the
tools (`sms-admin.py`, `generate-env.py`, `csp.py`, …), `sms-update`, `INSTALL.md`, the version's changelog section and `VERSION`. Never `.env`, `sms.config.yaml`,
secrets or the sms-api sources. `deploy/release/sms-update` (Python 3 stdlib; the tools need PyYAML and Docker Compose) runs on the server in the installation's
directory: `install` (empty directory: unpack, `generate-env.py`, `sms.config.yaml` from the example, start), `update [VERSION]` (refuses a downgrade; database
dump to `backups/` first, the last ten stay; replaces the package's files (`app/`, `db/`, `authentik/` completely, never `.env`/`sms.config.yaml`/`secrets/`),
adds missing `.env` keys with `generate-env.py`, `compose pull` + `up -d`, `migrate`, `seal`, app with this installation's `config.json` and CSP into `SITE_DIR`,
then checks that sms-api answers **in the new version**; on any failure it puts back the previous package's files and services and prints the command to restore
the dump), `rollback` (previous version's files and services, never the database), `app` (publish the app again after editing `sms.config.yaml`), `status`.
Packages are checked against their `.sha256` and kept in `.releases/` (current and previous). Tests: `deploy/release/test_release.py` (in `scripts/check.sh`).
Tried on 2026-12-27 with a local registry: install, update with a migration, a failing update (broken migration → back to the previous version), rollback,
refused downgrade. Migrations must keep the previous release working (add first, remove in a later release), since rollback runs the old app on the new schema.
The images are public packages of the organization (GHCR); dev and beta still run from their checkouts (`update.sh`).

**Dependabot (#90).** `.github/dependabot.yml` opens pull requests on Mondays, one per area (app npm, sms-api npm, API Docker image, `deploy/compose.yaml`
images, GitHub Actions), at most 5 open each; Each such PR runs the CI like any other. Merge them one at a time after
`scripts/check.sh` and the tests are green, like every other PR (squash); only version bumps that change something visible need a CHANGELOG line. The alerts and automatic security updates are
switched on in the repository settings (Settings → Advanced Security), not by this file.

**Image scan (trivy, #13).** Once a month, and after merging the Dependabot PRs for `compose.yaml`, scan what runs (high and critical only):

```sh
for img in $(docker compose images --format json | python3 -c 'import json,sys; print(*{i["Repository"]+":"+i["Tag"] for i in json.load(sys.stdin)})'); do
  docker run --rm -v /var/run/docker.sock:/var/run/docker.sock -v trivy-cache:/root/.cache aquasec/trivy:0.69.1 image --quiet --scanners vuln --severity HIGH,CRITICAL "$img"
done
```

Our own image (sms-api) has to come out clean: rebuild it (`build-api.sh` pulls the pinned base) or add an `overrides` entry in `api/package.json`.
The other images are the makers' own; a newer tag is the only lever. State on 2026-12-22 (no critical anywhere): PostgREST 0; rclone 4 high (busybox, x/net;
newest release); Postgres 13 high (OpenSSL, busybox in Alpine); Storage 31 high (mostly `tar` and `undici` inside it); Realtime 107 high (Debian base, 93 without
a fix). The newest tags of each (Realtime 2.194.3, Storage 1.112.28, Postgres 17.12.0.012) had the same counts. None of these services is reachable directly
from the internet: Caddy passes only the API paths through, and Storage/Realtime/PostgREST check the token on every request.
