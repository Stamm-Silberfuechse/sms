# Issue round 1 (2026-10-22): plans for the implementing agent

The user's requests of 2026-10-22, each a GitHub issue in Stamm-Silberfuechse/sms (numbers under each heading). The issues
are short; the details for implementing are here. Work through them one at a time, in the order below unless the user says
otherwise. Items marked **Decision** carry an assumption: if the user commented something else on the issue, follow the comment.

## How to work on an issue

1. **Only the development installation.** Code in `/opt/stacks/sms-dev` (branch `main`), deploy to
   `dev.sms.stamm-silberfuechse.de`. **Never touch `/opt/stacks/sms-beta` or run its `update.sh` unless the user explicitly says so.**
   Dev is usually switched off: `cd /opt/stacks/sms-dev/deploy && docker compose start` before, `docker compose stop` when done.
2. Read the issue and its comments (`gh issue view N --comments`), then the plan below. Comment on the issue when starting
   (`gh issue comment N --body "In Arbeit."`).
3. Branch from `main`: `git switch -c N-short-slug  (e.g. 14-update-mail-appearance)`.
4. Implement, following the design skill (`.claude/skills/sms-design`) and the conventions of the surrounding code. New migrations
   get pgTAP tests (`deploy/db/tests`), logic gets Vitest/API tests, user-visible behavior gets checks in a browser spec (`e2e/`).
5. Check: `scripts/check.sh`; `cd deploy && python3 sms-admin.py migrate && python3 sms-admin.py test` when the database changed;
   deploy to dev (`deploy/build-api.sh`, `deploy/build-frontend.sh /opt/stacks/caddy/site/sms-dev`); run the affected browser specs
   (`AUTHENTIK_ADMIN_TOKEN=… e2e/run.sh <spec>`; token: see `/opt/stacks/CLAUDE.md`), look at the screenshots in `e2e/out/shots`,
   desktop **and** phone. Test data must be clean afterwards (the e2e cleanup does it).
6. Docs: `deploy/README.md`, `e2e/README.md` (spec list), `/opt/stacks/CLAUDE.md` (SMS section) when something changed there.
7. Commit (message ends with `(#N)`, attribution lines as configured), push the branch, open a PR into `main`:
   `gh pr create --base main --title "<issue title> (#N)" --body "Closes #N …summary, tests…"`, then squash-merge it
   (`gh pr merge --squash --delete-branch`) and switch back to `main` and pull. The PR doesn't close the issue on its
   own (not the default branch): close it with a short comment naming the PR (`gh issue close N --comment "Erledigt in #PR, auf dev."`).
8. Issues opened by testers (from the beta) are not worked on unless the user asks for them.

---

## 1. One page width on desktop

Issue: #14

Pages use different `max-width`s (600 to 1800, mostly 1460, see `grep -rn "<v-container" src/pages`). Goal: one width for all pages.

- Add a constant/CSS once (e.g. `src/styles/settings` or a small `PageContainer` component, or a global `.page` class) with
  **max-width 1400px**, centered, and use it on every page in `src/pages` (including admin, finance, lists, calendar, members,
  galleries, mails, Account, Settings, History, public Gallery and Registration).
- Exceptions kept on purpose: the centered single cards (`Login.vue`, `AuthCallback.vue`, `NoAccess.vue`). Single-column reading
  content (live feed posts, the public registration form) may keep a narrower **inner** column, but the page/container itself has the
  common width so the app bar, titles and back arrows line up.
- `PageTitle` alignment checks exist in spec 08 (title aligned with the cards): keep them green.
- Acceptance: every page's content box is 1400px wide on a 1920px screen (add a check over a few pages in a browser spec, e.g. measure
  `.v-container` width on members, admin/organisation, calendar event, account).

## 2. One admin page for files

Issue: #15

Verwaltung has "Dateien" (`pages/admin/Files.vue`: storage per bucket, orphaned files, cleanup, thumbnails; `org.admin`) and
"Medien" (`pages/admin/Media.vue`: browse all stored files by folder; `media.read`). Merge into **one page "Dateien"**:

- Route `admin-files` (`/verwaltung/dateien`) with tabs **Übersicht** (storage per area, cleanup, thumbnails: only `org.admin`) and
  **Alle Dateien** (the folder browser of Media.vue: `media.read`). Show only the tabs the user may see; open "Alle Dateien" when only
  that one is allowed.
- Remove the separate nav entry "Medien" from `utils/navigation.ts`; keep `/verwaltung/medien` as a redirect to the new tab
  (`?tab=alle`). Page permission: `org.admin` or `media.read`.
- Move the two pages' content into components (`components/admin/StorageOverview.vue`, `components/admin/FileBrowser.vue`) so the page
  stays small. No database change.
- Adjust browser specs that open either page (`grep -rn "verwaltung/medien\|verwaltung/dateien" e2e`).

## 3. Lists = saved column configurations of the member table

Issue: #16

**Decision (from the user's words):** a list is only *which columns are visible, in which order*, and it always shows **members**. No
sources (groups, event participants), no filters, no templates per role.

- Data: keep the table `member_lists` (name, columns, shared, created_by). New migration: drop `kind`, `filters`, `source` (and `sort`
  if unused after the change), simplify the policies (own lists + shared ones; `org.admin` may change all), drop `lists.templates`
  from `app.permission_keys()`, `src/types/db.ts`, `src/utils/permissions.ts` and both configs (`sms.config.yaml` of dev; leave the beta's
  config file alone, note it in the PR).
- UI: the **Mitglieder** table (`pages/members/Index.vue`) gets a selector "Ansicht" (Standard + saved lists). Choosing one shows exactly
  its columns in its order (column catalog of `utils/lists.ts`, value functions reused; encrypted columns load through
  `loadSensitive` only when shown, as `utils/listData.ts` does now). Search, the status chips and CSV/PDF/Excel export keep working with
  the shown columns. Remember the last chosen view per browser (localStorage, wrapped in try/catch).
- The tab "Listen" becomes the place to create/edit/delete these configurations: name, column picker (`components/lists/ColumnPicker.vue`,
  drag to reorder), shared yes/no. Remove `FilterEditor.vue`, `SourcePicker.vue`, the event "Teilnehmerliste" button and the event
  source code in `listData.ts` (event participants are on the event's own registration list).
- Presets (Kontakt, Notfall und Gesundheit, Geburtstage, Adressen) stay as starting points when creating a list.
- Update spec 22 (lists part) accordingly; pgTAP `finance_lists.test.sql` lists part.

## 4. Mein Konto: whom I manage; a login can belong to a member or to a household

Issue: #17

Today a login is linked to exactly one person (`persons.account_id`); it acts for itself and for the children of households where that
person is a guardian (`app.actable_person_ids()`). Requests: (a) "Mein Konto" clearly shows the persons the login manages (itself and/or
the household's members); (b) Administration and Stammesführung choose whether a login is linked **to a member** or **to a household**.

**Decision (assumption, confirm on the issue if unclear):** a login linked to a household acts for the household's **children** (like a
guardian) without being a person itself (e.g. a parent who isn't in the member records). A household may have several logins; a login
may be linked to several households.

- Migration: table `household_logins (organization_id, household_id, account_id, created_at, created_by, primary key (household_id,
  account_id))` with RLS (readable by `persons.read`/`persons.write` and by the login itself; written by sms-api only). Extend
  `app.actable_person_ids()` with the children of households linked to `auth.uid()` (not when blocked: `app.is_blocked`). `me()` must
  list them (check `public.me()`), and `can_read_person`/RLS that rely on `can_act_for` follow automatically. pgTAP: acting for the
  children, not for the guardians/adults, nothing after unlinking or when blocked.
- sms-api (`routes/admin.js`): link/unlink a login to a household (`persons.write`), mirroring the person link (accounts row first,
  `grantAccess(user)`, activity log `login.link_household`), and include household links in `GET /api/admin/logins`.
- UI: Zugänge (`pages/admin/Logins.vue`) login dialog: "Verknüpft mit" → Mitglied (existing) or Haushalt (household picker); the
  household card on member/household pages shows linked logins. "Mein Konto" (`pages/Account.vue`): card "Ich verwalte" listing self
  and every managed person with avatar, group chips and a link; when nothing is linked, a short hint whom to ask.
- Invitations stay per person; linking an existing login to a household is done from Zugänge.
- Browser spec: link a test login to a household, it sees the children in "Mein Konto" and can open their pages.

## 5. "Beta"/"Dev" badge in the app bar

Issue: #18

- `layouts/Default.vue`: next to the title, a small chip from `config.deployment.stage`: `beta` → "Beta", `development` → "Dev";
  nothing for `production`/`staging` (or "Test" for staging). Colors from the theme (beta: primary tonal, dev: warning tonal), small
  (`size="x-small"`), not shifting the title on phones. Also on the login page if it has a title.
- Vitest for the stage → label mapping (put it in a small util); browser check on dev ("Dev" visible).

## 6. Registration: prefill the invited family members when signed in

Issue: #19

Signed-in parents can already pick family members on the public registration page (`pages/public/Registration.vue`, "Aus deiner
Familie"). New: those of the family who are **invited** are filled in automatically.

- Invited = member (via `group_memberships`) of one of the event's groups (`event_groups`) **or any of their subgroups** (groups are
  nested via `groups.parent_id`). Example: event for "Stamm Silberfüchse" (root) → both children (Meute and Trupp are subgroups); event
  for the Trupp only → only the Trupp child. An event without groups prefills nobody.
- sms-api `GET /api/public/registrations/:slug`: when an `Authorization` header is present and valid (like the POST does with
  `verify`), add `suggested: [person ids]` = persons the login may act for (`app.can_act_for`, asUser) who are invited (recursive CTE
  over `groups.parent_id`) and not yet registered (status ≠ cancelled). Compute in SQL as the user.
- Page: after `loadFamily`, call the existing `toggleMember` for each suggested id (it prefills name, birthday and decrypted health
  data); the chips still allow adding/removing. Keep the empty first form only if nothing was suggested.
- API test for the selection (invited via subgroup, not invited, already registered, other family); browser check in spec 07.

## 7. Registration page: signed-in menu in the app bar

Issue: #20

- `pages/public/Registration.vue` (and the public gallery page `pages/public/Gallery.vue` for consistency): when signed in
  (`currentUser()`), show at the right of the app bar an avatar (initials of the login's name, or the photo of the login's own
  person if there is one; the household name as tooltip/menu header). Click → menu: "Zum SMS" (`/`) and "Abmelden" (the app's logout).
- Not signed in: a text button "Anmelden" that signs in and comes back to the registration (so the family can be prefilled, #19).
- Works on phones (no overflow next to a long event title).

## 8. Desktop and mobile equally good; tables on phones

Issue: #21

The user's example was cut off: ask on the issue which table they meant, meanwhile review all of them at 390px and 1400px:
`members/Index.vue`, `admin/Logins.vue`, `admin/Log.vue`, `lists/List.vue` (after #16), `finance/FeeTable.vue`, `finance/SepaRuns.vue`,
`calendar/EventRegistrations.vue`, `members/PersonHistory.vue` (dialog table), `admin/PermissionMatrix.vue`, `admin/Privacy.vue`,
`mails/Edit.vue`, `calendar/SeriesAttendance.vue`.

- On phones a table shows as a list of compact rows/cards (Vuetify `v-data-table` `mobile` / `mobile-breakpoint`, or a `v-list`
  rendering with the 2–3 most important values and the rest on tap), never a horizontal page scroll. On desktop the full table.
- Add a browser check that runs a phone-sized pass over these pages: no horizontal overflow (`scrollWidth <= innerWidth`), as several
  specs already do for single pages; screenshots both sizes, look at them.

## 9. Push to administrators on new registrations; logins without members highlighted

Issue: #22

- **Push:** sms-api checks the Authentik group "Pending Approval" every 2 minutes (`authentik.groupMembers`, in `index.js` next to the
  retention timer). New table (migration) `public.registration_notices (account_id uuid primary key, seen_at timestamptz)`, no RLS
  policies (sms-api only). On the very first run, record everyone pending without notifying. For each new pending login: push (via
  `push.sendToAccounts`, kind `push`) to the approvers = members of the Authentik groups of roles with `org.admin`, `persons.write` or
  `all` (same pattern as `mail_pending` in `push.js`), title "Neue Registrierung", body the name/e-mail, url `/verwaltung/zugaenge`
  (tab Freischaltungen). Only when push is configured; logged. API test with fakes.
- **Highlight:** in Zugänge (`pages/admin/Logins.vue`) logins with no linked member (and, after #4, no household) get a visible marker
  (warning chip "kein Mitglied" in the Mitglieder column, and a filter option "Ohne Mitglied"). Browser check in spec 19.

---

## Added later the same day (issues #26–#30; #23–#25 are the pull requests of #14–#16)

## 10. Links on the start page, visible per group

Issue: #26

Administration and Stammesführung (`org.admin`) manage a list of outgoing links (title, address). They are shown on the start page
(`pages/Home.vue`) as a card "Links"; every link opens in a **new tab** (`target="_blank" rel="noopener noreferrer"`). For each link the
**groups** that see it are chosen (not roles). Example: three links (Docmost, Nextcloud, a partner's website) visible for the Führungsrunde only.

- Migration: `portal_links (id, organization_id, title, url, sort, created_at/by, updated_at/by)` and
  `portal_link_groups (link_id, group_id, primary key (link_id, group_id))`. `url` must start with `https://` (check constraint).
  RLS: `org.admin` reads and writes everything. Others read a link when a person of theirs (`app.my_person_ids()`) is a member of one of
  the link's groups **or of a subgroup of it** (use the recursive group helper the events policies use, see migration 0028) and are not
  blocked. **Decision:** a link with no group is visible to nobody but the administration (so a forgotten selection never leaks); the
  editor says so. Activity-log triggers for both tables (like the other org tables); pgTAP tests per case (admin, member of the group,
  member of a subgroup, other member, parent, blocked).
- UI: card "Links" on Home (only when the viewer sees at least one link), a pencil for `org.admin` opening a dialog (`FormDialog`) to
  add, edit, reorder (up/down buttons are enough) and delete links, with a group picker (`v-autocomplete` multiple, chips, the group tree
  from the organization store). The editor shows the group chips next to each link. Phone: the card is a plain list.
- Spec: admin creates a link for one group; a member of the group sees it, another member does not; the link has `target="_blank"`.

## 11. Parents only see events for their children's groups

Issue: #27

Today every signed-in member sees all events of all (non-restricted) calendars; a parent whose child is in the Meute sees the "Großfahrt
der Rover" and could register the child. New rule: an event that has groups (`event_groups`) is visible to the members of these groups **and
their subgroups**, and to their guardians (the family: `app.can_act_for`), plus everyone with `events.write` or `all` and the leaders of
the event's groups; an event **without groups** stays visible to all (Stamm-wide). This must hold in the **database** (RLS on `events`,
migration after 0036; start from the read policy of 0028), so the calendar, the start page, the registration page for signed-in
parents ("Aus deiner Familie") and the feed all follow. Check where else events are read with a different policy (galleries/Chronik of the
event, `event_registrations`, `event_attendance`) and keep them consistent. The public registration link (anonymous) is unchanged.
pgTAP per case (member of the group, member of a subgroup, parent of such a child, parent of a child in another group, event without
groups, leader, role with `events.write`), a browser check with the Rover event as in the picture.

## 12. Login without a member: say so properly

Issue: #28

A login that is not linked to any member (and has no role) only sees "Noch nicht freigeschaltet" and still gets a navigation full of
entries that lead nowhere. Improve (`pages/NoAccess.vue`, `layouts/Default.vue`, `router/index.ts` guard):

- Detect the state once: `session.me` has no organization (nothing linked, no role). Show a dedicated page for it: title "Dein Login ist
  noch keinem Mitglied zugeordnet", a sentence what to do ("Sag der Stammesführung Bescheid, mit welcher E-Mail du dich angemeldet hast:
  <email of the login>"), the contact of the organization when known, and the buttons "Abmelden" and "Erneut prüfen" (reloads `me()`).
- Contact: sms-api `GET /api/public/info` (no login needed) returns the name and `privacy.contact` of the installation's organization when
  there is exactly one; otherwise no contact line.
- Hide the navigation drawer entries (keep logo, "Mein Konto", "Abmelden") while in this state; every other route redirects to this page.
- Wording differs from "Kein Zugriff" (missing permission for a page), which stays as it is.
- Browser check with a throwaway login in "SMS Dev Testzugang" without a member (create via the Authentik API like `e2e/accounts.py`).

## 13. Account settings inside the SMS, not in Authentik

Issue: #29

Name, e-mail, password, authenticator app and security key are changed on Authentik's pages today ("Mein Konto" links to its flows). A
tester changed their name: the flow showed "Anfrage wurde verweigert – Ungültige nächste URL" (Authentik refuses the `next` address, here
the beta host) although the change was saved. Goal: handle these in the SMS frontend.

**This needs a design decision before coding** (security): the service account must not get `change_user` / `reset_user_password`
(they are global in Authentik: a leaked token could take over an administrator; see the decision in `/opt/stacks/CLAUDE.md`, "Accounts/media
round"). Options, to be put to the user in a comment on the issue:

1. *Quick fix:* link to the flows without the rejected `next` (or with an address Authentik accepts) and bring the user back with an
   explicit "Zurück zum SMS" link; keeps the redirect.
2. *In-app forms through Authentik's own flow API:* the app drives the user-settings / password-change flows with the **user's own
   Authentik session** from the browser (`/api/v3/flows/executor/<slug>/`, same origin problems: needs CORS or a reverse proxy path
   `/authentik/` in Caddy so the session cookie is shared), rendering the stages as SMS dialogs. No new rights, more work.
3. *In-app forms, sms-api changes the user:* needs per-user object permissions for the service account (Authentik RBAC object
   permissions), only for non-superuser logins; verify first that Authentik can assign them to new users automatically.

Recommendation: do 1 at once (fixes the error), then 2 as the real solution after the user agrees. Acceptance for 1: no error, the
changed name appears in the SMS after returning (the app reads the name from the token: refresh it, see `plugins/auth`).

## 14. Member search: first names and Fahrtenname

Issue: #30

The search field on Mitglieder finds neither first names nor the Fahrtenname although `searchKeys` lists them: Vuetify's `filter-keys`
only look at **column keys** of the table, and `first_name` / `nickname` are no columns. Fix in `pages/members/Index.vue`: filter the rows
yourself (a computed on top of `filtered`, remove `search`/`filter-keys` from the `v-data-table`): case- and umlaut-insensitive match of
every word of the query against first name, last name, nickname (Fahrtenname), member number and group names, so "Marica Beer", "Beer,
Marica" and "Eule" all find her. The saved views (`ListTable`) already search the shown texts; add the nickname there only if it is a
column. Vitest for the matching function (put it in `utils/`), browser check in `e2e/24-ui-round.mjs`.

## 15. One look for the same control: reusable UI components and a style guide

Issue: #35

Problem: the same kind of control is built differently page by page. Search fields alone have five widths (280 to 598 px), a placeholder
("Suchen", "Suchen (Name, E-Mail, Mitglied)", "In der Liste suchen") or a label, with and without a clear button; toolbars above tables
differ in order, spacing and wrapping; filter chips, dialogs and empty states likewise. `.claude/skills/sms-design/SKILL.md` already
describes some of it, but only as prose that is not followed or checked, and one recipe in it is wrong: "search via `:filter-keys`" only
searches column keys and caused the member search bug (#30). The fix is two-fold: make the right thing the easy thing (components), and
write it down where every session reads it (skill), with a check that notices drift.

Steps (one PR each, in this order):

1. **Inventory:** list every raw use of `v-text-field` with a magnify icon, `v-chip-group` filters, `v-data-table`, toolbars above tables
   and empty states (`grep`, as in the picture), decide the one standard for each, write it into the skill.
2. **Components in `src/components/ui/`** (small, typed props, German defaults, documented in the file header):
   - `SearchField.vue`: `v-model`, `placeholder` (default "Suchen"), clearable, compact outlined, `hide-details`, one width token
     (320 px on desktop, full width on phones); emits `update:modelValue` only.
   - `ListToolbar.vue`: slots `search`, `filters`, `actions`; search first and widest, filters after, actions at the end; wraps on phones.
   - `FilterChips.vue`: single or multiple choice, the selected/unselected look of the design skill.
   - `TableCard.vue`: card + `ListToolbar` + `v-data-table` with the standard props (hover, 25 per page, German loading and empty texts,
     phone layout from #21), search done by the component itself over the columns' texts (fixes the `filter-keys` trap for good).
   - `EmptyState.vue`: icon, text, optional action.
3. **Migrate the pages** to them, page by page (members, logins, log, fundsachen, galleries, finance, lists, history dialog, column
   picker, tag page), keeping behavior; screenshots before/after.
4. **Skill:** extend `sms-design/SKILL.md` with a "Components first" rule and a catalog of `components/ui` (what for, props, an example),
   correct the `filter-keys` advice, add a short checklist for new pages; keep it under ~300 lines or split into `sms-ui-components`.
5. **Enforce:** an ESLint rule (`no-restricted-syntax` on `VElement[name='v-text-field']` with `prepend-inner-icon="mdi-magnify"`, message
   "use <SearchField>") and a browser spec `25-ui-consistency` that measures all search fields, toolbars and filter chip rows on the main
   pages (same height, width token, placeholder pattern, no horizontal overflow on a phone), like the picture of this issue.

Depends on nothing; coordinate with #21 (tables on phones: `TableCard` is where the phone layout lives) and #14 (page widths, done).

## 16. Search and navigation dialog with keyboard shortcuts

Issue: #36

Like the search of the Vuetify documentation: a dialog in the middle of the screen with one input, grouped results and keyboard control;
used to jump to pages, members, events and groups. Plus shortcuts for convenient use.

- Component `components/CommandPalette.vue` (`v-dialog`, centered, max-width 600, fullscreen on phones), mounted once in
  `layouts/Default.vue`; a button "Suchen" with the shortcut hint in the app bar opens it (icon only on phones).
- Open with **Ctrl/⌘ + K** and with **/** (not while typing in an input or textarea); **Esc** closes; **↑/↓** move, **Enter** opens, **Tab** is
  not trapped. `?` opens a small dialog listing all shortcuts.
- Navigation shortcuts as sequences like GitHub (`g` then a letter, within 1.5 s, not in inputs): `g h` start, `g m` Mitglieder, `g k`
  Kalender, `g f` Fotos/Chronik, `g n` Mails, `g d` Fundsachen, `g a` Verwaltung, `g c` Mein Konto; only those the user may open
  (same rules as the navigation drawer, `utils/navigation.ts` and the route `meta.permissions`). Put the shortcut list in one
  typed table (`utils/shortcuts.ts`) used by the key handler, the help dialog and the hints in the results.
- Sources: (1) pages and admin pages the user may open, (2) members (name, nickname, groups; read once on opening with
  `persons?select=id,first_name,last_name,nickname,group_memberships` and kept in memory, RLS decides what is visible; **no** health or
  bank data), (3) upcoming and recent events, (4) groups, (5) actions (Mein Konto, Einstellungen, Abmelden, "Neues Mitglied" with
  `persons.write`). Matching: case- and umlaut-insensitive, every word of the query must occur, prefix matches first, page entries before
  people at equal rank (`utils/search.ts`, Vitest). At most 8 results per group; empty query shows the pages and the last opened results
  (localStorage, wrapped in try/catch).
- Accessibility: `role="combobox"` input with `aria-activedescendant`, results `role="listbox"`/`option`, announcements via
  `aria-live`; focus returns to the previous element on close.
- Spec `25-search`: open with Ctrl+K and with `/`, type a member's first name, Enter opens the member; `g m` navigates; a parent only
  finds their own family (and no admin pages); phone: opens fullscreen.

## 17. Order of the tabs under Verwaltung → Organisation

Issue: #37

The user says the order is not correct (`/verwaltung/organisation?tab=awards`) without saying which. What is there: tabs Allgemein, Mail, Rollen,
Gruppenarten, Halstücher, Felder, Kalender, Farben; the window items in the markup have another order (awards before kinds), which also
makes the slide transition run the wrong way. **Ask on the issue**; proposal if there is no answer: Allgemein, Rollen, Gruppenarten,
Halstücher, Felder, Kalender, Farben, Mail (identity, people and structure, data, then the look and the mail server). Keep tab and window-item
order identical, keep `?tab=` addresses working (also for old links), update the specs that click tabs by name.

## 18. Finanzen → Einstellungen: fix the look

Issue: #38

`components/finance/CreditorSettings.vue`: the section title "Gläubigerdaten für Lastschriften" overlaps the label of the first field
(negative margin of `.form-section-title` inside a card without padding above), fields are full width (1260 px) although they hold short
values, hints sit unevenly. Fix: use the card's own title/subtitle (`v-card-item`), `form-grid` with sensible widths (name wide, IBAN and
BIC side by side, Gläubiger-ID half), consistent hint style, the save button aligned like in the other settings cards; same checks on a phone
(see the pictures). Look at how the Mail tab (`MailSettings.vue`) and Datenschutz do their cards and align with them (see #35 for the shared
look). Screenshot before/after in the PR.

## 19. Version format `<year>.<month>.<day>+<iteration of the day>`

Issue: #40

Today: `VERSION` holds `2026.10` and builds add `+<UTC build time>` (`2026.10+20261022.1555`), app and server differ by their build minute. Wanted:
`2026.10.22+3`: the date, and the how-many-th version of that day. Not implemented yet (the user asked for the issue only).

- Numbers without leading zeros (semver-compatible): `2026.10.22+3`. The date is the commit date in Europe/Berlin.
- **Decision to confirm on the issue:** the iteration. Recommendation, stateless and reproducible: the number of commits of that day on the branch up to and
  including the built commit (`git rev-list --count --since=… --until=… HEAD`); app and server of one commit get the same version. Alternative: a
  counter per installation that the build scripts increment (state to keep, differs between dev and beta for the same commit).
- Implementation points: one script `scripts/version.sh` printing the version (used by `deploy/build-frontend.sh`, `deploy/build-api.sh`,
  `deploy/update.sh`, the API `Dockerfile` ARG and `vite.config.mts`); drop the `VERSION` file or keep it only for the base of the app's
  release notes; `src/utils/version.ts` (`versionLabel`, `buildTime`) and its tests, `VersionCard.vue`, `deploy/api/src/version.js`,
  `GET /api/version` and `src/utils/version.test.ts`/`deploy/api/test/version.test.js`; keep the commit hash and "-dirty" next to it.
  Docs: `deploy/README.md` ("Versions"), `/opt/stacks/CLAUDE.md`, README. Builds from a dirty tree: `2026.10.22+3-dirty`.

## 20. "Mein Konto" and "Deine Rollen" belong to Mein Konto, not Einstellungen

Issue: #41

`pages/Settings.vue` has a card "Konto" (button "Konto verwalten" to Authentik) and a card "Deine Rollen". Both belong to `pages/Account.vue`.

- Remove the card "Konto" from Settings: everything the button opens at Authentik is already reachable from Mein Konto (name and e-mail, password,
  authenticator app, security key). Check Authentik's settings page (`accountUrl()` in `plugins/auth.ts`) for anything else worth a link (sessions, connected
  apps) and add it to Mein Konto as one more entry; then `accountUrl` and the button are gone from Settings.
- Move "Deine Rollen" to Mein Konto and show the card **only when the login has roles** (`session.org.roles.length > 0`; the chips from the
  organization's roles as now; the line "Du leitest … Gruppen" belongs into this card). No card without roles (no "Du hast keine Rolle").
  A leader without a role sees no card (decide: show the leader line in "Ich verwalte" instead, or leave it out).
- Settings keeps: Darstellung, Benachrichtigungen (this device), Über diese Installation (administration).
- Update specs that look for these cards (`grep -rn "Deine Rollen\|Konto verwalten" e2e`), add a check: a parent has no roles card, the
  Stammesführung has one on Mein Konto and none on Einstellungen.

## 21. Sent mail: only one preview

Issue: #42

`pages/mails/Edit.vue`: a sent mail shows the mail twice, the card "Die Mail" at the bottom ("genau so, wie sie verschickt wurde") and, behind the button
"Vorschau", the same in an overlay dialog.

- For mails that are not editable (waiting for approval, approved, sent): no button "Vorschau" and no dialog; the card "Die Mail" shows the mail
  (`sent_html` if sent, otherwise the preview rendered on opening the page, as the button does now).
- For drafts (editable): the button and dialog stay (the user edits and wants to look without leaving the form); do not add the inline card there.
- Spec 03 (mails): adjust where it clicks "Vorschau" on a sent mail; add a check that a sent mail has exactly one `.mail-frame` and no Vorschau button.

## 22. Work on `main`

Issue: #44

Facts (2026-10-22): `origin/main` is at `1e34088` (2026-07-14, the Firebase app, now in `legacy/`); `supabase-migration` is 74 commits ahead (549 files),
and `main` is an ancestor of it, so a **fast-forward** works, no merge and no force. Leftovers on the remote: the branch `claude-session`. The
standing rule "never push to main without asking" is lifted by this issue only once the user says "go".

Steps (when the user says go):

1. `git tag firebase-final origin/main && git push origin firebase-final` (the old state stays findable).
2. `git push origin supabase-migration:main` (fast-forward, no `--force`). Check `gh api repos/Stamm-Silberfuechse/sms --jq .default_branch` is `main`.
3. Switch the checkouts: `/opt/stacks/sms-dev`: `git switch main && git branch --set-upstream-to=origin/main`. **Do not touch `/opt/stacks/sms-beta`** (beta only on
   request); when the user updates the beta the next time, `git switch main` there first (note it in `deploy/README.md`).
4. Replace every mention of `supabase-migration` (`grep -rn supabase-migration` in the repo, `/opt/stacks/CLAUDE.md`, the memory files
   `feedback_sms_issue_workflow.md` and `feedback_sms_beta_only_on_request.md`, the helper scripts `commit.sh`, `ic.sh`, `pr.sh` in the scratchpad, and
   the "How to work on an issue" section of this file): branches `N-slug` start from `main`, merge into `main`.
5. Ruleset for `main`: not enforceable (private repository on the free plan), so the process is the protection: **nothing goes to `main` directly**.
   Every change has an issue, a branch `<issue number>-<short-name>`, a pull request ("Closes #N") and a squash merge. See `docs/timeline.md`.
6. After a week without problems: delete `supabase-migration` and `claude-session` on the remote, `git fetch --prune` everywhere.
7. Check nothing else points at the old branch: Backrest/`update.sh` (`git pull` follows the checked-out branch), `.github/workflows/ci.yml`
   (`branches:`), README badges.

## 23. CI and deployments through a runner on the VPS

Issue: #45

Goal: proper builds and official deployments through GitHub Actions, built and deployed **on the VPS** by a self-hosted runner. Do after #22's issue (main).

- **Decision: visibility.** A self-hosted runner executes the code of workflows; in a **public** repository a pull request from a stranger could run code on the
  VPS. Options: (a) make the repository **private** (recommended; then the testers need access to the issues: add them as collaborators with the
  Triage role, or use a separate public repo only for issues), (b) stay public and allow workflows only on `push` to `main`/tags and for the repository's
  own branches ("Require approval for all outside collaborators" in the Actions settings, never `pull_request_target`). The `.github/workflows/ci.yml` already in the repo
  (the `gh` token now has the `workflow` scope) is the starting point.
- **Runner:** `actions/runner` under its own unix user `gh-runner` on the VPS (labels `self-hosted`, `sms`), as a systemd service (`./svc.sh install gh-runner && ./svc.sh start`
  needs sudo: the user runs it). It needs Docker for the builds, which is root-equivalent: therefore only this one (private) repository, no secrets at GitHub
  (the `.env` files stay on the host, the workflows only call the scripts in `deploy/`), `concurrency` so only one build runs at a time (8 GB RAM, no swap yet),
  workspace and image cleanup after each run.
- **Workflows:** `ci.yml` (`runs-on: [self-hosted, sms]`: `scripts/check.sh`, pgTAP against a throwaway database stack, on pushes and branches of the repo);
  `deploy-dev.yml` (manual `workflow_dispatch` and optionally on push to `main`: `deploy/build-api.sh`, `deploy/build-frontend.sh`; only when the dev stack runs);
  `release.yml` (on a tag `v<year>.<month>.<day>+<n>` per the version issue: checks, then `deploy/update.sh <tag>` of the **beta**, in a GitHub environment `beta` with a
  required reviewer = the user, so nothing reaches the beta without the user's click; `gh release create --generate-notes` from the closed issues and PRs).
- Rollback: `update.sh` already takes a database dump first; the release job prints its path in the summary; rolling back = a workflow run with the previous tag.
- Docs: `deploy/README.md` (CI section), `/opt/stacks/CLAUDE.md`, and the release recipe replaces the parked `docs/plans/later-releases/` (reuse what fits, the Docker-image
  variant stays parked).
- Order: private/public decision → runner → `ci.yml` green → `release.yml` with approval → `deploy-dev.yml`.

## 24. Mail templates only under Verwaltung

Issue: #46 (see the list)

`pages/mails/Index.vue` has a button "Vorlagen" next to "Neue Mail". Remove it: the templates (look of the mails, MJML) are managed under Verwaltung →
Mailvorlagen (`admin-mail-templates`, `pages/admin/MailTemplates.vue`) by the administration. **Decision:** the page and its navigation entry need
`org.admin` only (Administration and Stammesführung both have it); today `mails.approve` is enough too (`utils/navigation.ts`, `router/index.ts`
`meta.permissions`) — drop that. Choosing a template while writing a mail stays as it is (read access). Check `mail_templates` RLS for writes
(`org.admin`), specs 03/08 (they open the templates page: through Verwaltung, not the mails page), and a check that a user with only `mails.write` or
`mails.approve` neither sees the button nor can open `/verwaltung/mailvorlagen`.

## 25. Event cover image: button and dialog

Issue: #47 (see the list)

`pages/calendar/Event.vue` (button) and `components/calendar/EventCoverDialog.vue` (dialog), with `EventCoverBanner.vue`.

- **No image yet:** instead of a small white pill "Titelbild" floating above the card, show a clear, calm call to action in the place the image will be: a dashed
  full-width area (height like the banner, 16:5) with the icon and the text "Titelbild hinzufügen" (only for `events.write`; others see nothing). With an image: the
  banner with a small button "Ändern" in its corner (as today, but named so).
- **Dialog:** a vertical layout: the preview on top over the full width (the banner with the focal point control when an image exists; a dashed empty state with
  "Noch kein Titelbild" when not), below it the actions in a row with the primary action first: "Bild hochladen" (flat, primary), "Aus der Galerie wählen" (tonal),
  "Entfernen" (text, red, only with an image); then the focus slider and the hint text; "Schließen" only. On phones the dialog is fullscreen (`FormDialog` does that),
  buttons stack.
- Keep behavior (upload to the event's gallery, consent rules, `cover_focus_y`), check the specs 12 (event cover) and update their selectors; screenshots before/after.

## 26. Marking group leaders

Issue: #48 (see the list)

The user remembers marking specific members of a group as leader in an earlier version. Today it exists but is hard to find: on `pages/groups/Index.vue` every member row
has a small outlined star ("Zur Leitung machen", tooltip only, visible only with `groups.write`), the dialog "Hinzufügen" has no leader option, and the member page shows
leaders only as a star in the group chip. **Ask on the issue** where it was expected; meanwhile:

- Groups page: replace the star icon by a labelled control per row: a clickable chip "Leitung" (filled, primary) / "Mitglied" (outlined) with a tooltip, available for `groups.write`;
  leaders are listed first with a heading "Leitung" above the other members.
- "Hinzufügen" dialog (members to a group): a checkbox "als Leitung" per selected person (or a switch for the whole selection).
- Member page: in the groups card the chip of a group shows the star for leaders; with `groups.write` a menu on the chip ("Zur Leitung machen" / "Leitung entziehen", "Aus der
  Gruppe entfernen").
- Rules stay: only `groups.write` changes the function (`app.guard_leader` trigger); a group's leaders may edit their group's data as today. Spec 06/17 cover the toggle: add the new
  controls.
