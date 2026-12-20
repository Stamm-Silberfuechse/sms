# Plan: logins, calendars, attendance, account page, media (October 2026)

> **Status: implemented (migrations 0027-0032, specs 16-20).** Deviations from the plan below:
> - Migration numbers: calendars 0027/0028, image copies 0029, media 0030, logins 0031, account preferences 0032.
> - **G (logins):** the service account does *not* get `change_user` / `reset_user_password`: both are global in Authentik, so a
>   leaked token could change a superuser's e-mail or password. Therefore no name/e-mail edit and no "send recovery mail" in the
>   app; those stay with the person (Authentik's "Passwort vergessen" / user settings flow, linked from "Mein Konto").
>   "Deactivate" became **block** (`login_blocks`: roles and persons vanish from every access rule), which also works for
>   tokens that are still valid. Approve/reject, sign out everywhere and second-factor reset are in the app.
>   Not done: tab "Anwendungen" (managed Authentik groups are marked in `sms.config.yaml` but the app doesn't list them yet),
>   the notification mail linking to the SMS page, a badge on the navigation.
> - **H (Mein Konto):** e-mail change and password go through Authentik's flows; no confirmation-link table. Preferences: `push`
>   (master), `feed`, `newsletter` (per address, `mail_optouts`); newsletters are BCC mails, so there is no per-recipient
>   unsubscribe link.
> - **D:** no `series_attendance` RPC; the table page reads with ordinary queries under the same RLS.
> - **C:** no "Meine Kalender" default filter; restricted calendars are simply not listed for logins that can't see them.

Eight features the user asked for after the Chronik release. Read the "How this codebase works" section of
[`../2026-10-chronik/README.md`](../2026-10-chronik/README.md) first: conventions, commands, tests and the definition of
done are the same and are not repeated here.

| # | Feature | Size | Migration |
|---|---|---|---|
| A | [Edit dialogs show the stored values](#a-edit-dialogs-show-the-stored-values) (task 6) | S–M | – |
| B | [Group badges link to the group](#b-group-badges-link-to-the-group) (task 5) | S | – |
| C | [Calendars are assigned to groups](#c-calendars-are-assigned-to-groups) (task 3) | M | 0027 |
| D | [Attendance at Gruppenstunden](#d-attendance-at-gruppenstunden) (task 4) | M | 0028 |
| E | [Image sizes and thumbnails](#e-image-sizes-and-thumbnails) (task 2) | M | 0029 |
| F | [Media overview](#f-media-overview) (task 8) | M | 0030 |
| G | [Logins, groups and roles in SMS](#g-logins-groups-and-roles-in-sms) (task 1) | L | 0031 |
| H | [Account page "Mein Konto"](#h-account-page-mein-konto) (task 7) | L | 0032 |

## Order

1. **A** first: it's a bug the user hits now, and the shared draft helper it introduces is used by every later dialog.
2. **B**: small, independent.
3. **C** before **D**: attendance lists come from the groups of an event, and C decides where those come from.
4. **E** before **F**: the media page shows the thumbnails E creates and flags the files that lack them.
5. **G** before **H**: H's password, e-mail and session actions use the Authentik client G extends.

One commit per feature (two for G and H: backend, then UI), each deployed and covered by the full e2e run before the
next one starts. Migration numbers are assigned in the order written; renumber if the order changes.

## Decisions taken as defaults (the user can overrule them before the step starts)

| Question | Default in this plan |
|---|---|
| Can everyone see every calendar? | No. A calendar is either **"für alle"** or **"nur für die zugeordneten Gruppen"**. "Intern" gets the second setting, assigned to the Führungsrunde. |
| Who records attendance at a Gruppenstunde? | Leaders of the event's groups (as today) and `registrations.write`. Ticking is allowed from the day of the event on, not only afterwards. |
| Avatar size | 512 px square stays as the stored image (below the 600 px limit), plus a new 128 px variant for lists and chips. |
| Where do password changes happen? | In Authentik's own password-change flow, opened from "Mein Konto". Password and login flows are the parts that are allowed to stay in Authentik. |
| Changing the login e-mail | The user requests it in SMS. The change only takes effect after they click a confirmation link sent to the new address. |
| How much power does the SMS service account get in Authentik? | Enough to view, edit, deactivate and approve **ordinary** users and to manage the membership of groups marked as SMS-managed. It can never touch superusers, service accounts or `akadmin`, and it can't delete users (that stays a platform-admin action). |
| Permission for the media page | New permission `media.read` for Administration and Stammesführung. |

---

## A. Edit dialogs show the stored values

**Problem.** Opening "Bearbeiten" on the event page sometimes shows an empty or partly empty form. One cause is
already fixed (`structuredClone` of a reactive array in `EventEditDialog`). Other dialogs use different patterns, and
the user reports that prefilling is unreliable in general.

**Steps**
1. **Reproduce first.** New e2e spec `16-edit-prefill.mjs`: for each edit dialog, open it on a known record and compare
   every field with the database row from `rest()`. Cover a single event, a series event, an all-day event, an event
   with registration fields and a place, a group, a member section, a household, a Fundsache, a mail, the award
   dialog, the organization dialogs (role, kind, field, calendar), photo info, and the Fahrtenbericht. Run it against
   the current build and write down which dialogs fail and why before changing anything.
2. **Known causes to check in each of the 24 `FormDialog` users:**
   - deep copies of reactive data without `toRaw` (`structuredClone` throws, and the dialog stays empty);
   - the draft is reset once on mount or on `@open` while the record is still loading (event page: `event` arrives
     asynchronously), so the dialog keeps the empty first copy;
   - `RichTextEditor`: its `watch(html)` must replace the editor content when the value changes from outside, also when
     the editor is created after the value has been set;
   - `v-select`/`v-autocomplete` whose items load after the value, which then shows an id or nothing;
   - date and time fields built from UTC strings, so a value near midnight shows the wrong day.
3. **One helper for all dialogs:** `src/composables/draft.ts`:
   ```ts
   const { draft, reset, dirty } = useDraft(() => props.event, e => ({ title: e?.title ?? '', ... }))
   ```
   It deep-copies with `toRaw` and resets on every open and whenever the source changes while the dialog is closed. It
   also exposes `dirty` (closing a dialog with unsaved changes asks first, the same `confirm()` as elsewhere).
   `FormDialog` gets an optional `loading` prop that shows a skeleton instead of an empty form until the source exists.
   Migrate all dialogs to it in the same commit and add a Vitest test for `useDraft` (reactive arrays, nested objects,
   reset on reopen).
4. Spec 16 must pass on desktop and phone width. Add a line to the design skill: "edit dialogs use `useDraft`".

**Done when** spec 16 passes and no dialog builds its draft by hand anymore (`grep structuredClone src` only finds
`useDraft`).

---

## B. Group badges link to the group

- `GroupChip.vue` gets a `link` prop (on by default). When the viewer may see the groups page (`groups.read`, or
  leading or belonging to that group), the chip becomes `:to="{ name: 'groups', query: { gruppe: id } }"`. Otherwise it
  stays a plain chip. Inside clickable rows (calendar list, member list) use `@click.stop`, so the chip doesn't also open
  the row.
- `pages/groups/Index.vue` reads `?gruppe=` on load and on route change: it selects that group, opens its parents in the
  tree and scrolls it into view. Selecting a group in the tree updates the query with `router.replace`, so reloading
  and sharing a link keep the selection, and the back button returns to where the chip was clicked.
- Places: member page (memberships, history), event page, gallery page, calendar list, member list.
- e2e: add to spec 01: click the chip on a member page → the groups page opens with that group selected. Then reload →
  it's still selected.

---

## C. Calendars are assigned to groups

**Today:** `groups.calendar_id` exists, but nothing in the app uses it beyond the field in `GroupEditDialog`. Calendars
are readable by every member. The Führungsrunde is not a group in the dev data yet.

**Model (migration `0027_calendar_groups.sql`)**
- `calendar_groups (organization_id, calendar_id, group_id)`, composite foreign keys, `on delete cascade` on both sides.
  The existing `groups.calendar_id` values are copied into it, then the column is dropped.
- `calendars.visibility text not null default 'all' check (visibility in ('all', 'groups'))`.
- `app.can_see_calendar(calendar)`: true when the calendar is `all`, or when the viewer
  - is in one of its groups or their subgroups,
  - acts for someone who is,
  - leads one of those groups,
  - has `events.write` or `org.admin`.
- Event RLS: events in a `groups` calendar are only readable by viewers who can see the calendar. Everything that reads
  events through security-definer functions gets the same check: `chronik()`, `my_feeds()`, `person_photos()`, and the
  public registration and gallery APIs (public pages stay as they are: the published link is the permission).
- Config and import: a calendar in `sms.config.yaml` gets `groups: [keys]` and `visibility`. The old `calendar:` key on
  groups is still accepted on import (`sms-import/1`) and mapped onto the calendar, so old files keep working. Update
  `apply_config`, `import`, `IMPORT.md` and both config files.

**UI**
- Admin → Organisation → Kalender: the calendar dialog gets "Gruppen" (multi-select from the group tree) and "Sichtbar
  für": "alle" / "nur die zugeordneten Gruppen". The list shows the groups as chips.
- `GroupEditDialog`: the calendar field goes away. The group page shows the calendars the group is assigned to, linked
  to the calendar page filtered to them.
- New event: choosing a calendar pre-selects its groups (the user can still change them). Choosing groups first suggests
  the calendar they belong to when there's exactly one.
- Calendar page: the calendar filter defaults to "Meine Kalender" (calendars of my groups and the groups of people I act
  for, plus all `all` calendars). The choice is remembered per device.

**Data:** `admin/faker_factory/sms_seed.py` gets a group "Führungsrunde" (no parent, kind "Gremium") with the dev leaders
in it, the "Intern" calendar assigned to it with visibility `groups`, and one weekly "Gruppenstunde" series per Meute and
Sippe calendar. These are needed for D. Re-import the dev data with `--replace`. Check with the user first, since
`--replace` also removes data entered by hand on sms-dev, for example the real "Elternabend" photo: export and restore
that photo, or import without `--replace`.

**Tests:** pgTAP for `can_see_calendar` and the event policies (a member of Meute sees no "Intern" event; a Führungsrunde
member does; a parent sees the calendar of their child's group). e2e: extend spec 02 (assign a group, visibility,
filter "Meine Kalender", a group-only event is hidden from `other`).

---

## D. Attendance at Gruppenstunden

**Today:** `event_attendance` and `EventAttendance.vue` exist for events without registration, but the card only shows
after the event has ended and only lists people when the event has groups. For a weekly series, leaders must open each
date one by one.

**Changes**
1. **On the day itself:** the attendance card shows from the start of the event's day for those who manage it (people
   ticking during the Gruppenstunde on a phone). Family members still see their own entries only afterwards.
2. **Series rows carry groups:** creating or editing a series writes the groups to every date of it (check
   `EventEditDialog`'s series path; C's calendar default fills them in for new series).
3. **Series overview** (new page `/kalender/reihe/<seriesId>/anwesenheit`, linked from each series event's attendance
   card and from the group page as "Anwesenheit"): a table with the members of the series' groups as rows and the dates
   as columns (the last 12 dates, scroll for more). Clicking a cell toggles attended. Each row ends with "x von y"; each
   column has a header with the number present. On phones, a list per date. Guests (people outside the groups) appear as
   rows below a divider once they were ticked on any date.
4. **Quick access:** the home page shows leaders a card "Heute: Gruppenstunde Meute Wölfe – Anwesenheit eintragen" on days
   with a Gruppenstunde of a group they lead.
5. **RPC** `series_attendance(series uuid, since date)` returns `{dates[], people[], marks[]}` in one round trip, with
   the same access as `event_attendance` (via `app.manages_registrations`). Writing keeps using the table with its
   policies (an upsert or delete per cell, as today).
6. "Mein Verlauf" and the member page count Gruppenstunden attendance ("23 Gruppenstunden in 2026"), which also helps
   with the Halstuch criteria.

**Tests:** pgTAP: a leader of Meute can tick on the Meute series and can't on the Sippe series. A parent reads their
child's marks only. e2e: new spec `17-attendance-series.mjs` (leader ticks in the table, the member page shows the count,
a phone screenshot).

---

## E. Image sizes and thumbnails

**Today:** the browser shrinks every upload: gallery 2048 px + a 480 px thumbnail, avatars cropped to 512 px. Lists
still load the full 512 px avatar for a 32 px chip. Feed photos, covers and Fundsache photos each pick their own sizes.
Images uploaded before thumbnails existed have none.

**Fixed set of sizes** (one table in `src/utils/images.ts`, used by every upload):

| Kind | Stored | Variants |
|---|---|---|
| Avatar | 512 px square JPEG (q 0.85) | `-sm` 128 px |
| Gallery photo | longest side 2048 px (q 0.85) | `-thumb` 480 px, `-md` 1024 px (photo wall and phone viewer) |
| Feed photo | 2048 px | `-thumb` 480 px |
| Event cover | the gallery photo's variants (no own copy) | – |
| Fundsache | 1600 px | `-thumb` 480 px |

- The browser keeps creating the variants on upload (no load on the server, works offline-first). It sends WebP when
  `canvas.toBlob('image/webp')` works, otherwise JPEG. Avatars stay JPEG for e-mail clients.
- Every place that shows images asks for the smallest variant that fits: `PersonAvatar` uses `-sm` up to 128 px,
  `PhotoWall` uses `-md` on rows taller than 240 px, and the viewer uses the full image only when zoomed.
  `utils/storage.ts` gets `variantPath(path, 'sm' | 'thumb' | 'md')`, and signed URLs are cached per path as they are
  now.
- **Backfill and safety net in sms-api** (`deploy/api/src/thumbs.js`, `sharp`): `POST /api/admin/storage/thumbnails`
  (`org.admin`) walks the buckets, creates missing variants for images uploaded before this change, and reports what it
  did. It is also run by `sms-admin.py thumbnails`. Its node tests use small fixture images.
- Migration `0029_image_variants.sql`: `photos.medium_path`, `persons.avatar_small_path` (or derive the path by
  convention; decide while implementing and write it into `deploy/README.md`). Deleting an image deletes its variants (the
  existing cleanup in `utils/gallery.ts`, the avatar editor, feed and Fundsachen, plus `storage/cleanup`).

**Measure:** before/after transfer size of the member list (165 avatars) and a gallery page with 100 photos in the e2e
`review` run, written into the commit message.

---

## F. Media overview

**Goal:** a read-only page **Verwaltung → Medien** for Administration and Stammesführung. It shows every stored file
per storage location as a tree, with its variants and who uploaded it when, and what in the app uses it. It grows out of
`pages/admin/Files.vue` (which keeps its cleanup button).

- **Permission** `media.read` (add to `app.permission_keys()`, `Permission`, `AREAS`, both config files, then
  `provision`). Administration and Stammesführung get it.
- **Data** (migration `0030_media.sql`): RPC `media_objects(org, bucket, prefix)` (security definer, checks
  `media.read`) reads `storage.objects` within the organization's prefix: path, size, mime type, `created_at`,
  `owner_id` → name via `account_names()`. It also returns the folder level (`prefix` → child folders with count and
  total size), so the tree loads lazily. `media_usage(org, paths[])` resolves what uses a file: person (avatar), gallery
  and event (photo, cover), feed post, Fundsache, newsletter attachment, event file. A file nobody uses is marked
  "verwaist".
- **Storage locations:** the top level of the tree is the storage backend from the Storage service's configuration,
  shown as "Server (lokal)" today and "Google Drive" or "S3" once switched (`deploy/storage-drive.sh`). sms-api reports it
  in `GET /api/admin/storage/info` (backend, buckets, total size, free disk space for local).
- **UI:** two panes on desktop (tree left, list right; one pane with a back button on phones). Folders show resolved names
  instead of UUIDs ("Galerie: Sommerlager 2026", "Mitglied: Anna Beispiel"). The list shows a preview (the smallest
  variant), file name, size, type, uploaded at, uploaded by, variants present (badges `sm` / `thumb` / `md`, red when
  missing) and "verwendet von" as a link. Filters: "nur verwaist" and "ohne Vorschau". Sizes are summed per folder and
  bucket.
- Read-only for now: there are no delete or move actions (the cleanup button stays as it is).
- **Tests:** pgTAP (`media.read` required, the organization prefix enforced, names resolved). e2e spec
  `18-media.mjs` (stafue opens the page, the e2e gallery's photo shows with its variants and uploader; `other` gets no
  access).

---

## G. Logins, groups and roles in SMS

**Goal:** nobody opens Authentik's admin interface any more. Authentik remains only for sign-in, registration, password
reset and sign-out (its flows). Everything an administrator does today in Authentik moves into **Verwaltung →
Zugänge**.

**What the SMS already does** (`deploy/api/src/routes/admin.js`, service account `sms-platform-dev`): list logins of the
organization, link a person to a login, send invitations (flow `sms-invitation`), and add or remove members of the SMS
role groups.

**What moves into SMS**

| Task | Today in Authentik | In SMS |
|---|---|---|
| Approve a self-registration | Users → user → Groups → remove "Pending Approval" | "Freischaltungen" tab: list of pending registrations with e-mail, date and confirmed status. Buttons: "Freischalten" (optionally link to a person right away) and "Ablehnen" (deactivates the account, a platform admin deletes it). |
| See all logins | Directory → Users | "Zugänge" tab: name, e-mail, linked persons, roles, last sign-in, active/inactive, pending invitations. Search and filter. |
| Edit a login | user form | Name and e-mail (an admin change takes effect immediately and is logged). |
| Deactivate or reactivate | `is_active` | Switch with confirmation; it also ends all sessions. |
| Password forgotten | recovery link by hand | "Link zum Zurücksetzen senden" (Authentik's recovery e-mail via the API). |
| Lost phone with MFA | authenticator devices | "Zweiten Faktor zurücksetzen" (lists and deletes the user's devices). |
| Sign out everywhere | sessions | "Überall abmelden". |
| Roles | group membership | As today, plus a role matrix per login on one screen. |
| Access to other apps (Fermate, later SILVA, Songbook) | groups such as "Fermate Admins" and app policies | "Anwendungen" tab: per app, which groups have access and who is in them. Only groups marked `{"sms": {"managed": true}}` are listed. |
| Notification about a new registration | Authentik notification e-mail linking to Authentik | The mail links to the SMS page "Freischaltungen" (change the notification rule's text in the blueprint). |

**Backend**
1. **Read the live API schema first** (`/api/v3/schema/`). Don't rely on remembered field names (rule from
   `/opt/stacks/CLAUDE.md`). Find out which RBAC permissions this Authentik version needs for each call: user
   view/change, recovery e-mail, sessions, authenticator devices, group membership.
2. **Role "SMS Plattform"** (created by `sms-admin.py provision`) gets exactly those permissions. Group membership
   rights are granted per object on the managed groups only (role groups, "Pending Approval", app groups), never
   globally. Verify the limits with negative tests: the token can't make anyone a superuser, can't change `authentik
   Admins`, and can't edit or deactivate superusers or service accounts.
3. **Guards in sms-api as a second wall** (`deploy/api/src/authentik.js`): every write first loads the target user and
   refuses superusers, service accounts, `akadmin` and the caller themselves (no locking yourself out), unless the
   caller is a platform admin and the action is allowed for platform admins. A user only appears for an organization
   when they are linked to one of its persons, hold one of its roles, or are pending (pending users are shown to
   platform admins and to `org.admin` of the organization the registration was meant for; until registration moves into
   SMS, that means all organizations, which is only the Silberfüchse today).
4. **Every action is logged** in `audit_log` (subject `login:<uuid>`, action, by whom). The history dialog of a login
   shows it.
5. New routes in `admin.js` (each with node tests against a fake Authentik):
   `GET /api/admin/registrations`, `POST /api/admin/registrations/:uid/approve|reject`,
   `PATCH /api/admin/logins/:uid`, `POST /api/admin/logins/:uid/active`, `/recovery`, `/sessions/end`,
   `/mfa/reset`, `GET /api/admin/apps`, `POST /api/admin/apps/:group/members`.
6. Migration `0031_login_admin.sql`: nothing in Authentik moves into the database. It only adds `accounts.is_active`
   and `accounts.last_login_at` (mirrored on every list call, so the member page can show "Zugang deaktiviert" without
   asking Authentik) and the audit subject.

**UI:** `pages/admin/Logins.vue` becomes a page with tabs **Zugänge · Freischaltungen · Rollen · Anwendungen**. A
login's detail opens in a side sheet (desktop) or a full-screen dialog (phone) with the actions above, each confirmed
with `confirm()` and reported with `useNotify()`. The member page's `LoginCard` links to it. A badge with the number of
pending registrations appears on the "Verwaltung" navigation entry.

**Remaining reasons to open Authentik** (written into `deploy/README.md` as the list to shrink later): creating new
applications or OIDC providers (blueprints, done by the operator), brand and flow texts (blueprints), superuser
management.

**Tests:** node tests for each route and guard; pgTAP for the new columns and the audit entries; e2e spec
`19-logins.mjs` with throwaway Authentik users (`accounts.py`): register-like pending user → approve in SMS → can sign
in; deactivate → can't; recovery mail is requested (check `MAIL_DRY_RUN` log). Delete everything afterwards.

---

## H. Account page "Mein Konto"

**Goal:** like the legacy "Dein Silberfuchs-Account" (`legacy/src/pages/Auth/Account.vue`: name, avatar, e-mails with
newsletter flag, phones, password). Every signed-in person has one page at `/konto` for their login, their own details
and the children they manage, plus account-wide notification choices. Einstellungen keeps only device settings (theme,
"Benachrichtigungen auf diesem Gerät").

**Sections**
1. **Login:** name and e-mail of the login, "Passwort ändern" (opens Authentik's password-change flow, which then returns
   to `/konto`), "E-Mail-Adresse ändern" (enter the new address → sms-api mails a confirmation link valid for 24 h →
   clicking it changes the e-mail in Authentik and in `accounts`), "Zweiten Faktor einrichten" (Authentik's
   authenticator setup flow), "Auf allen Geräten abmelden".
2. **Ich:** when the login is linked to a person, their own details with the fields the person may edit about
   themselves (contact data, address, nickname, avatar; health and bank sections if the organization allows
   self-service for them). It reuses the sections of the member page (`SectionEditDialog`, `AvatarEditor`), so there is
   no second form to maintain.
3. **Meine Familie:** one card per person the login acts for (`can_act_for`): avatar, name, group chips (B), links to
   their member page, their photo page and their registrations. Photo consent is shown and changed here too.
4. **Benachrichtigungen (für dein Konto, auf allen Geräten):** switches per kind, each for e-mail and push:
   Newsletter, neue Termine meiner Gruppen, Live-Feed-Beiträge, Erinnerungen an Anmeldefristen, Freigaben (for
   admins). The page links to "Einstellungen" for "this device".

**Backend**
- Migration `0032_account_preferences.sql`: `account_preferences (account_id, key, email boolean, push boolean)` with
  RLS "own rows only" and defaults in `app.preference(account, key)`. The newsletter opt-out works per e-mail address,
  because newsletters go to household addresses, not logins: `mail_optouts (organization_id, email, kind, created_at)`.
  "Mein Konto" writes it for the login's e-mail and the addresses of the households the login belongs to. Every
  newsletter gets an unsubscribe link (a signed token, no sign-in needed) that writes the same table.
- `deploy/api/src/push.js` (`handleNotification`) and the newsletter sender (`mail.js`) check the preferences or opt-outs
  before sending. That is the "global" switch. The device subscription stays the per-device switch.
- E-mail change: `POST /api/account/email` (sends the link), `POST /api/account/email/confirm` (token). Session end:
  `POST /api/account/sessions/end`. These are new routes in a new file `deploy/api/src/routes/account.js`, which uses the
  Authentik client from G and acts only on the caller's own account.
- Navigation: the avatar menu at the top right gets "Mein Konto" (first entry), above "Einstellungen" and "Abmelden".

**Tests:** pgTAP (preferences only for oneself; opt-outs written by token). Node tests (a push is skipped when the
preference is off, a newsletter skips opted-out addresses, the e-mail token expires and works once). e2e spec
`20-account.mjs` with the `other` account (edit own phone, switch off feed push, then a new feed post sends no push to
them in the push log; e-mail change in dry-run mode).

---

## Docs to update per feature

As in the Chronik plan: `deploy/README.md` (data model, access, API table), `README.md`, `e2e/README.md` (new specs
16–20), the design skill (`useDraft`, clickable group chips, image variants), and `/opt/stacks/CLAUDE.md` (test counts,
the "Remaining reasons to open Authentik" list, the media page).
