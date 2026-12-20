# Round 2 (issues #73–#78): implementation plan

Written for an implementer who has not seen the conversation. Read this whole file first, then `docs/plans/2026-10-issues/README.md`
("How to work on an issue") and `.claude/skills/sms-design/SKILL.md` (components, layout rules). Every section names the issue, the files
to touch, the data model, the rules and the tests. Where something is a decision, it is already taken here; do not re-open it, but if the
code contradicts this plan, stop and comment on the issue instead of guessing.

## Rules (unchanged, repeated because they matter)

- **Only dev.** Code in `/opt/stacks/sms-dev`, deploy to dev only (`deploy/build-api.sh`, `deploy/build-frontend.sh /opt/stacks/caddy/site/sms-dev`,
  `cd deploy && python3 sms-admin.py migrate`), or the workflow `deploy.yml` with target `dev`. **Never the beta** unless the user says so.
- **Process:** issue exists → branch `<issue>-<short-name>` from `main` → commits → PR into `main` with "Closes #N" → squash merge right away. **Don't wait for CI** (user's decision 2026-10-23); `scripts/check.sh` and the tests run locally before committing, as before.
  **Never push to `main` directly.** One issue per branch/PR.
- **Done** = migration + pgTAP, `scripts/check.sh` green, deployed to dev, e2e spec(s) passing with clean data, screenshots looked at,
  docs updated (`deploy/README.md` and/or `docs/…`), **a line in `CHANGELOG.md` under `## Unveröffentlicht`** (once #75 exists), PR merged.
- Never edit an applied migration; add a new one. Numbers are reserved below so parallel branches don't collide:
  `0043` #76, `0044` #77, `0045` #73, `0046` #74 (#75 and #78 need none).
- New tables of an organization: RLS on, policies, `create trigger zz_activity after insert or update or delete … execute function
  app.log_activity()` (activity log, see 0033), and `touch` for `updated_at` where present. Re-run `python3 sms-admin.py migrate` (it also
  re-applies `db/grants.sql`).
- A new permission key goes into `app.permission_keys()` (redefine the function in your migration with the full list, see 0034), into
  `src/utils/permissions.ts` (role editor), into `deploy/sms.config.example.yaml` and the dev `sms.config.yaml` roles, then `provision`.
- UI: German, "du", Vuetify components and `src/components/ui/*` first (lint rule enforces it). Dialogs through `FormDialog` + `useDraft`.
- Texts in German in the app; code comments in English.

Suggested order: #78 → #76 → #77 → #75 → #73 → #74 (each independent except #77 needs #76).

---

## 1. Hooks: configurable notifications (#73)

Goal: the administration configures, per area and event, which action (mail or push) goes to whom. First area: Fundsachen. Designed so
other areas (events, mails, …) can be added later by adding a trigger and an entry in a catalog.

### Data (migration 0045_hooks.sql)

```sql
create table public.hooks (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations on delete cascade,
  area text not null check (area in ('fundsachen')),                -- extend the list per new area
  event text not null check (event in ('created', 'updated', 'claimed', 'archived', 'deleted')),
  action text not null check (action in ('mail', 'push')),
  to_creator boolean not null default false,       -- the login that created the row (created_by)
  to_actor boolean not null default false,          -- the login that caused this event ("letzte Bearbeitung")
  to_roles uuid[] not null default '{}',            -- public.roles ids: all members of these roles
  note text not null default '',
  enabled boolean not null default true,
  created_at timestamptz not null default now(), created_by uuid default auth.uid(),
  updated_at timestamptz, updated_by uuid,
  unique (organization_id, id)
);
```

- RLS: read and write only `app.can(organization_id, 'org.admin')`.
- Trigger `app.notify_fundsache()` (after insert/update/delete on `public.fundsachen`, security definer) decides the event:
  insert → `created`; update where `claimed` changed false→true → `claimed`; `archived` false→true → `archived`; any other update →
  `updated`; delete → `deleted`. It does **only** `pg_notify('sms_notify', json_build_object('type', 'hook', 'area', 'fundsachen',
  'event', <event>, 'org', organization_id, 'id', id, 'title', title, 'created_by', created_by, 'by', auth.uid()))` — the row is gone for
  `deleted`, so title and creator travel in the payload. Only notify when an enabled hook exists for (org, area, event) (`exists` check), to
  keep the channel quiet.
- Skip when `current_setting('app.skip_activity', true) = 'on'` (maintenance, e2e cleanup), same as `app.log_activity`.

### sms-api

- New `deploy/api/src/hooks.js` with `handleHook(event, { db, push, mailers, authentik, log })`, called from `handleNotification` in
  `push.js` when `event.type === 'hook'`.
  1. Load enabled hooks for `(org, area, event)` as service.
  2. Recipients per hook: `created_by` if `to_creator`, `by` if `to_actor`, and for `to_roles` the members of each role's Authentik group
     (`roles.authentik_group` → `authentik.groupMembers()` → `uuid`). Remove `event.by` (no notification about your own action),
     de-duplicate.
  3. `push`: `push.sendToAccounts(ids, { title, body, url }, 'hooks')` — add `hooks` to the preference kinds (Mein Konto shows a switch
     "Benachrichtigungen der Verwaltung"; see how `feed` is handled in `src/pages/Account.vue` and `account_preferences`).
  4. `mail`: e-mail addresses from `public.accounts.email` of the ids; send one mail per recipient through the organization's mailer
     (`mailers.forOrg(org)` or whatever `mailers.js` exposes; respect `dry_run`), plain German text + HTML via `mail.js` helpers.
  5. Texts (one place, `HOOK_TEXTS` in `hooks.js`): title `Fundsache angelegt: <title>` / `geändert` / `als abgeholt markiert` /
     `archiviert` / `gelöscht`; body `<Name des Auslösers> hat die Fundsache „<title>“ <verb>.`; url `/fundsachen?id=<id>` (none for deleted).
     The actor's name comes from `public.accounts.name`.
  6. Log with `log.info({ hook, recipients, sent })`; never log mail addresses.
- `POST /api/admin/hooks/:id/test?org=` (org.admin): runs the hook once with a fake event (`title: 'Test'`, `by` = caller, so the caller
  is **not** removed for the test) and returns `{ recipients, sent }`.
- Tests in `deploy/api/test/hooks.test.js`: recipient resolution (creator, actor removed, roles, de-dup), text per event, mail vs push
  dispatch with stubbed push/mailer.

### App

- Page `src/pages/admin/Hooks.vue`, route `verwaltung/benachrichtigungen` (name `admin-hooks`, `meta.permissions: ['org.admin']`), card on
  `pages/admin/Index.vue` ("Benachrichtigungen", icon `mdi-bell-cog-outline`, text "Wer bei welchem Ereignis eine Mail oder Push bekommt"),
  entry in `utils/navigation.ts` so search (Ctrl+K) finds it.
- Table (the `ListToolbar`/data-table pattern of other admin pages): Bereich, Ereignis, Aktion, Empfänger (chips), Aktiv (switch inline),
  menu: Bearbeiten, Test auslösen, Löschen. Button "Hook hinzufügen" → `FormDialog`: Bereich (select, only "Fundsachen" now), Ereignis
  (select with German labels), Aktion (radio Mail/Push), Empfänger (checkboxes "Ersteller", "Wer es ausgelöst hat", multi-select Rollen),
  Notiz. Validation: at least one recipient.
- Catalog of areas/events with German labels in `src/utils/hooks.ts` (+ unit test), mirrored by the check constraint.

### Tests

- pgTAP `deploy/db/tests/hooks.test.sql`: only org.admin reads/writes hooks; the trigger sends the right event (use `listen`/`pg_notify` is
  hard in pgTAP: instead factor the event decision into `app.fundsache_hook_event(old, new)` returning text, and test that).
- e2e `e2e/27-hooks.mjs`: admin creates a push+mail hook "Fundsachen angelegt → Rolle Führungsrunde"; another account creates a Fundsache;
  check via the API that the hook exists and the "Test auslösen" endpoint returns recipients ≥ 1 (mail is dry-run on dev). Clean up hooks
  and Fundsachen created.

---

## 2. Announcements (#74)

### Data (migration 0046_announcements.sql)

```sql
create table public.announcements (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations on delete cascade,
  title text not null check (length(title) between 1 and 200),
  body_html text not null default '',                 -- rich text, sanitized when rendered (see below)
  links jsonb not null default '[]' check (jsonb_typeof(links) = 'array'),   -- [{"label": "Zur Anmeldung", "url": "/anmeldung/…"}]
  event_id uuid,                                       -- optional: announcement for an event
  visible_from timestamptz not null default now(),
  visible_until timestamptz,                           -- null = no end
  created_at timestamptz not null default now(), created_by uuid default auth.uid(),
  updated_at timestamptz, updated_by uuid,
  unique (organization_id, id),
  foreign key (organization_id, event_id) references public.events (organization_id, id) on delete set null (event_id)
);
create table public.announcement_groups (
  organization_id uuid not null, announcement_id uuid not null, group_id uuid not null,
  primary key (announcement_id, group_id),
  foreign key (organization_id, announcement_id) references public.announcements (organization_id, id) on delete cascade,
  foreign key (organization_id, group_id) references public.groups (organization_id, id) on delete cascade
);
```

- New permission `announcements.write` (add to `app.permission_keys()`; roles Administration has `all`; give it to Stammesführung and
  Führungsrunde in `sms.config.example.yaml` and the dev `sms.config.yaml`; the beta's config is changed only when the beta is updated).
- Visibility: `app.announcement_visible(a public.announcements)`: member of the org and now between from/until, and (no groups, or a group
  in `app.my_audience_groups()`) — the same audience rule as events (migration 0042: groups and their subgroups, the families of members,
  the leaders). Writers (`announcements.write`) always see all, including expired ones.
- RLS: select = visible or writer; insert/update/delete = `app.can(org, 'announcements.write')`. Same for `announcement_groups` (select when
  the announcement is visible).
- Links: check in a trigger that every `url` starts with `https://`, `http://` or `/` and every label is 1–60 characters, max 5 links.
- Sanitizing: `body_html` comes from `RichTextEditor`; render it through `src/utils/html.ts` (dompurify, the same function `EventReport.vue`
  uses). No server-side sanitizing needed since only the app renders it.

### App

- `src/components/home/Announcements.vue` at the top of `Home.vue` (above the tiles): one card per visible announcement (newest first, max 5,
  "Alle anzeigen" if more), icon `mdi-bullhorn-outline`, title, rendered body, link buttons (first flat primary, others tonal; internal paths
  via `router-link`, external with `target="_blank" rel="noopener"`), footer "für <Gruppen> · <Autor> · <Datum>" in small text. Writers get a
  `⋮` menu (Bearbeiten, Löschen) and a button "Ankündigung" next to the section (or in the empty state for writers only; readers see nothing
  when there is nothing).
- `src/components/announcements/AnnouncementDialog.vue` (FormDialog + useDraft): Titel, Text (`RichTextEditor`), Links (repeater: Beschriftung
  + Adresse, add/remove, max 5), Gruppen (multi-select of groups, empty = "alle"), Sichtbar ab (date), Sichtbar bis (date, optional). Props:
  `initial` (for prefill) and `announcement` (edit).
- Event dialog (`components/calendar/EventEditDialog.vue`): a switch "Auch als Ankündigung veröffentlichen" at the end of the form, shown only
  with `announcements.write` and when creating or editing a single event (not a series). After a successful save, if on, open
  `AnnouncementDialog` prefilled: title = event title, text = description (as paragraphs), groups = the event's groups, `visible_until` = event
  start (or registration deadline when registration is on), links = `[{ label: 'Zur Anmeldung', url: '/anmeldung/<slug>' }]` when the event has
  registration, else `[{ label: 'Zum Termin', url: '/termine/<id>' }]`, `event_id` = the event. The user can change everything and save or cancel.
- Event page: if announcements with this `event_id` exist, show a small hint "Angekündigt am …" in the event header card for writers.

### Tests

- pgTAP `announcements.test.sql`: member of a targeted group sees it, a parent of such a member sees it, others don't; untargeted visible to all
  members; expired invisible to readers, visible to writers; non-writers can't insert; bad link URL (`javascript:…`) refused.
- Vitest for any helper (link validation, prefill from event).
- e2e `e2e/28-announcements.mjs`: writer creates an announcement for one group with a link; a member of that group sees it on Home and the button
  works; a member of another group doesn't; event dialog switch opens the prefilled dialog. Clean up.

---

## 3. Changelog (#75)

### File and format

`CHANGELOG.md` at the repository root, German, newest first, **no images** (the page and a CI check refuse `![`):

```markdown
# Änderungen

## Unveröffentlicht

### Neu
- Ankündigungen auf der Startseite, auch direkt aus dem Termin-Dialog.

## 2026.10.23+4 – 23.10.2026

### Neu
- Suche und Navigation: Strg/⌘+K, „/“ und „g“ + Buchstabe.
### Geändert
- …
### Behoben
- …
```

Categories: `Neu`, `Geändert`, `Behoben`, `Entfernt`. Each line is concrete and user-facing (what changes for whom), one sentence, optionally
`(#N)`. Write the first version by summarizing the merged PRs of `v2026.10.23+4` (`gh release view v2026.10.23+4`) into the section
`## 2026.10.23+4 – 23.10.2026` (that release exists already).

### App

- Page `src/pages/Changelog.vue`, route `aenderungen` (name `changelog`, for every signed-in user), title "Änderungen".
- Import the file at build time: `import changelog from '../../CHANGELOG.md?raw'`; render with `marked` (add as dependency, exact version
  pin) and sanitize with dompurify (`utils/html.ts`); images are stripped (`FORBID_TAGS: ['img']`). Each `##` version becomes a card; the
  card of the running version (`utils/version.ts`, app version) gets a chip "Diese Version". The `Unveröffentlicht` section is shown only
  when the stage is not production, titled "Noch nicht veröffentlicht".
- `components/VersionCard.vue`: button "Änderungen" (`mdi-text-box-outline`, `:to="{ name: 'changelog' }"`) in the card actions, before
  "Kopieren". Also an entry "Änderungen" in `utils/navigation.ts` for the search dialog.

### Release workflow (`.github/workflows/release.yml`)

The tag's version is computed from the commit (`scripts/version.sh`: date + number of first-parent commits that day), so the workflow
writes the version into the changelog **in a commit of its own on `main`** — the one allowed direct push to main, done by the workflow:

1. Input `ref` is removed: releases are always cut from the current `main`. Check out `main` with `fetch-depth: 0`.
2. Fail with a clear message if `## Unveröffentlicht` is missing or has no list item.
3. Compute the version of the commit about to be made: today in Europe/Berlin (`TZ=Europe/Berlin date +%Y.%-m.%-d`) and
   `n = 1 + number of first-parent commits of today on main` (same counting as `scripts/version.sh`). Put this in a small script
   `scripts/next-version.sh` (+ use it nowhere else).
4. Rewrite `CHANGELOG.md`: the heading `## Unveröffentlicht` becomes `## <version> – <dd.mm.yyyy>`, and a new empty `## Unveröffentlicht`
   is inserted above it. Script `scripts/changelog-release.py` (stdlib only, ruff-clean) with a `--check` mode for step 2.
5. Commit as `github-actions[bot]` with message `Changelog <version>` and push to `main` (permissions: `contents: write`). Then verify
   `scripts/version.sh HEAD` equals the computed version (fail otherwise: someone merged in between; re-run).
6. Run checks + database tests (as now) on that commit, tag `v<version>`, create the release with **notes = the changelog section**
   (`--notes-file`), not `--generate-notes`.
- Document in `deploy/README.md` (CI section) and `docs/timeline.md` (process) that the changelog commit is the only direct push to `main`.

### Deploy workflow (`.github/workflows/deploy.yml`) and `deploy/deploy.sh`

- For target `beta` (and later production): before deploying, check the checked-out ref: if it is a tag `v<version>`, `CHANGELOG.md` must
  contain `## <version> – `; otherwise the `## Unveröffentlicht` section must have at least one item. Fail with a German message
  ("Kein Changelog-Eintrag für …"). Do the check in `deploy/deploy.sh` (so it also applies by hand) via
  `python3 scripts/changelog-release.py --has <version-or-unreleased>`. Dev is not checked.

### Tests

- `scripts/changelog-release.py` unit tests with Python's `unittest` (run by `check.sh`? keep it simple: add a `python3 -m unittest
  discover scripts` line to `scripts/check.sh` in the ruff container).
- Vitest for the page's parsing helper (sections, current-version detection, no images).
- e2e: extend `26-ui-consistency` or a new small `29-changelog.mjs`: Einstellungen → "Änderungen" opens the page, it has a version card and
  no `<img>`.

---

## 4. Registration: open and close by hand (#76)

### Data (migration 0043_registration_state.sql)

- `alter table public.events add column registration_state text not null default 'auto' check (registration_state in ('auto', 'open', 'closed'))`.
- Redefine `app.registration_open(event uuid)`:
  `registration and starts_at > now() and case registration_state when 'closed' then false when 'open' then true else coalesce(registration_deadline, starts_at) > now() end`.
  Keep signature and grants (it's used by RLS on `event_registrations`/`registration_submissions`, migration 0013).
- `app.set_registration_state(event uuid, state text)` (security definer, `app.manages_registrations(org, event)` required, else raise
  `42501`): sets the column. The event row's normal update policy needs `events.write`, but leaders who organize registrations must be able
  to switch it too, hence the function. Logged by the existing activity trigger on `events`.
- `registration_closed_at timestamptz` is **not** needed; "closed" for #77 means `not app.registration_open(id)`.

### sms-api

- `deploy/api/src/registration.js` `closedReason()`: add `registration_state` ('closed' → "Die Anmeldung ist geschlossen."; 'open' ignores
  the deadline). The public registration route must select the new column. Update its test.

### App

- `src/utils/registrations.ts` `closedReason()` the same (+ Vitest), and a helper `registrationStatus(e)` → `{ label, color }`:
  "offen bis <Frist>" (auto), "offen (von Hand geöffnet)" (open), "geschlossen" (closed or deadline passed), "Termin hat begonnen".
- `components/calendar/EventRegistrations.vue`: in the card header the status chip; for organizers buttons "Anmeldung schließen" (when open)
  and "Wieder öffnen" (when closed; sets `open`) and, when state is not `auto`, a menu entry "Automatisch (nach Frist)". Confirm dialog for
  closing ("Niemand kann sich dann mehr anmelden. Du kannst sie wieder öffnen."). Call `rpc('set_registration_state')`.
- Event dialog: the deadline field gets the hint "Wird kommuniziert; die Anmeldung schließt dann automatisch, wenn du sie nicht von Hand
  öffnest oder schließt."
- Home "Offene Anmeldungen" and the public page use the same helper.

### Tests

- pgTAP: open/closed/auto behaviour of `app.registration_open`, a non-organizer can't call the setter, a group leader of the event's group can.
- e2e: extend `07-registrations.mjs`: close → public page says closed and a submit is refused; reopen after the deadline (set the deadline in
  the past via REST) → accepts again.

---

## 5. Direct debit for an event (#77)

Needs #76. Reuses the SEPA builder of the fees (`deploy/api/src/routes/finance.js`, `deploy/api/sepa/sepa_build.py`).

### Data (migration 0044_event_debits.sql)

```sql
alter table public.sepa_runs add column event_id uuid;            -- set for runs of an event debit (year stays null)
alter table public.sepa_runs add foreign key (organization_id, event_id) references public.events (organization_id, id) on delete set null (event_id);

create table public.event_debits (                                  -- "Lastschrift-Ereignis"
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  event_id uuid not null,
  sepa_run_id uuid,
  collection_date date not null,
  reference text not null,
  person_ids uuid[] not null,                                       -- the members debited (ids only, as requested)
  amounts numeric(10, 2)[] not null,                                -- same order as person_ids
  total numeric(10, 2) not null,
  created_at timestamptz not null default now(), created_by uuid default auth.uid(),
  unique (organization_id, id),
  foreign key (organization_id, event_id) references public.events (organization_id, id) on delete restrict,
  foreign key (organization_id, sepa_run_id) references public.sepa_runs (organization_id, id) on delete cascade
);
```

- RLS: read `fees.read`; no insert/update/delete policies (sms-api writes as service after checking permissions, like `sepa_runs`). Activity
  trigger on.
- Who is debited: registrations of the event with `status = 'registered'`, `paid = false`, a `person_id` (members only), and the event has a
  `registration_fee > 0`. Amount = `registration_fee` per registration. A person registered twice (shouldn't happen) counts once.
- Skipped (shown, not debited): registration without member ("kein Mitglied"), bank problem (`bankProblem()` in finance.js: no IBAN / invalid /
  no mandate / no mandate date / no holder), already paid.

### sms-api (`routes/finance.js`)

- `GET /api/finance/event-debit/preview?org=&event=` (fees.write + bank.read): returns `{ items: [{ person_id, name, amount }], skipped:
  [{ name, reason }], total, closed }`; `closed = not app.registration_open(event)`.
- `POST /api/finance/event-debit` `{ org, event, collection_date, reference, seq_type = 'OOFF' }`: refuses (409) while the registration is
  open; builds the XML with `runSepa` exactly like the fee run (same creditor settings, mandate data per person, encrypted XML via vault),
  inserts `sepa_runs` (with `event_id`, `year = null`) and `event_debits` (ids + amounts), sets `paid = true` on the included registrations,
  logs `app.log_event` ("Lastschrifteinzug für <Termin> erstellt"). Returns the run id.
- `DELETE /api/finance/sepa/:id` (exists): when the run has an `event_id`, also delete its `event_debits` row (cascade) and set `paid = false`
  again for the debited registrations of that event (only those in `person_ids`).
- Tests (`deploy/api/test/finance.test.js`): preview skips correctly; POST refused while open; XML has one transaction per item with the
  right amount and reference.

### App

- `components/calendar/EventRegistrations.vue`: button "Lastschrifteinzug erstellen" (`mdi-bank-transfer-in`) for users with `fees.write` and
  `bank.read`, only when the event has a fee and the registration is closed. Opens `components/finance/EventDebitDialog.vue`: Einzugsdatum
  (default: next bank day + 2), Verwendungszweck (default `<Termin-Titel> <Jahr>`), table of items (Name, Betrag) and skipped (Name, Grund),
  total; "Erstellen" → POST, then download the XML (`GET /api/finance/sepa/:id/xml`) and show a success hint "Datei bei der Bank hochladen".
- If the event already has debits: list them in the card ("Eingezogen am …, n Mitglieder, Summe, XML herunterladen").
- `pages/finance/Index.vue` / `components/finance/SepaRuns.vue`: runs with `event_id` show the event title (link) instead of the year; filter
  chips "Beiträge" / "Termine".

### Tests

- pgTAP: `event_debits` readable with `fees.read` only; not writable by authenticated.
- e2e: extend `22-mail-finance-lists.mjs` (it has the `kasse` account and a test year 2099): create a test event with fee and two registered
  members with bank data (use existing placeholder members with bank details), close registration, preview shows 2, create, XML downloads,
  registrations paid, undo the run → unpaid again. Clean up event and runs.

---

## 6. Households tab (#78)

No migration. Households already exist (`households`, `household_members`, `household_logins`; components
`components/members/HouseholdsCard.vue`, `HouseholdSection.vue`, `HouseholdAssignDialog.vue`).

### App

- `components/PeopleTabs.vue`: tabs Mitglieder · Gruppen · **Haushalte** · Listen (position 3), `show: session.can('persons.read')`,
  icon `mdi-home-account`. Route `mitglieder/haushalte` (name `households`) → `pages/households/Index.vue`; route `mitglieder/haushalte/:id`
  (name `household`) → `pages/households/Household.vue`. Mind the order in the router: put both before `mitglieder/:id`.
  `current` in PeopleTabs must treat `household` as `households`. Add both to `utils/navigation.ts` (search).
- **Index:** `ListToolbar` with `SearchField` (matches household name, member names, city: use `utils/search.ts` `matchesQuery`), button
  "Haushalt anlegen" (persons.write; dialog: Name, Adresse, Telefon, E-Mail → then go to the new household). `v-data-table` (mobile: the
  card layout used by other tables, see #21's work in `MembersTable` or the design skill) with columns Haushalt, Erziehungsberechtigte
  (chips), Kinder (chips), Adresse (street, zip city), Logins (count of `household_logins`). Row click → household page. Empty state via
  `EmptyState`. Data: one query `households(*, household_members(role, person:persons(id, first_name, last_name, status)), household_logins(count))`.
- **Household page:** title = household name, back to the tab. Cards: "Haushalt" (name, address, phone, e-mail; edit button → dialog),
  "Personen" (list with role chip Erziehungsberechtigt/Kind, link to the member, `⋮` Rolle ändern / Entfernen; "Person hinzufügen" → person
  picker (search over members) + role), "Logins" (the household logins as on the member page today — move that UI), "Löschen" in the page
  menu (confirm; only when no persons remain, or explain that persons stay and only the household is removed). Reuse the logic of
  `HouseholdSection.vue` / `HouseholdAssignDialog.vue` (move code, don't duplicate).
- **Member page:** `HouseholdsCard.vue` becomes read-only: per household the name, the person's role, address, and the other members (names
  only), plus a button "Zum Haushalt" (`:to="{ name: 'household', params: { id } }"`). Remove edit, assign, "Hier austragen", "Eigener
  Haushalt" and "Person hinzufügen" from the member page. When the person has no household and the viewer has `persons.write`: a text link
  "Haushalte verwalten" to the tab.
- `PersonNewDialog.vue` (creating a member) may keep creating/choosing a household as today — that is creation, not editing; keep it.
- Remove components that become unused (lint will tell).

### Tests

- Update `e2e/06-households-organization.mjs`: households are created/edited on the tab; the member page shows the link and no edit
  controls. Spec 24/26 (UI consistency) must still pass (search field width, no horizontal scroll on phones) — add the two new pages to the
  page lists of 26.
- Vitest for the household search/match helper if you add one.

---

## After all six

- `CHANGELOG.md` `Unveröffentlicht` lists all six features.
- Full e2e run green (`e2e/run.sh`), pgTAP and `check.sh` green, dev deployed.
- Update `/opt/stacks/CLAUDE.md` (SMS section: hooks, announcements, changelog process, registration states, event debits, households tab;
  migrations 0043–0046) and `docs/timeline.md`.
- Tell the user; **do not** release or deploy to the beta unless asked.
