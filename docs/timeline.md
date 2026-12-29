# Timeline

What happened to the repository and the installations, and what is still to do. Newest entries at the bottom; planned actions are
`[ ]` with a date, done ones `[x]`. Add a line here whenever something structural happens (moves, renames, deletions).

## How we work (since 2026-10-22, updated 2026-12-29)

Numbers up to #364 before 2026-12-20 refer to the archive `Stamm-Silberfuechse/sms-archiv`; later ones to `Stamm-Silberfuechse/sms`.

1. **Issue first** (German, short, with a picture for anything visible). Pictures live on the branch `images` (`<yyyy-mm>/<issue>-<what>.png`),
   nothing else does; they are made on dev with placeholder data, never on the beta. Link:
   `https://github.com/Stamm-Silberfuechse/sms/raw/images/<yyyy-mm>/<file>.png`.
2. **Branch** `<issue number>-<short-name>` from `main`, e.g. `14-update-mail-appearance`.
3. **Pull request** into `main` ("Closes #N"), **auto-merge** (squash) once CI is green (`ci.yml` on GitHub's runners), the branch is deleted;
   the issue gets a comment naming the PR. No force-push: an already pushed branch takes `main` as a merge.
4. **Nothing is pushed to `main` directly** (the one exception: the `Changelog <version>` commit of the Release workflow). Every visible change
   adds a line under `## Unveröffentlicht` in `CHANGELOG.md`.
5. Develop and test on dev only; the beta is updated only when the user says so (Deploy workflow, self-hosted runner started on demand).

## Done

- [x] 2026-10-22 `main` is now the Supabase version (fast-forward from `supabase-migration`); the old Firebase app is the tag `firebase-final` (#44).
- [x] 2026-10-22 Issue round 1 (#14–#48) implemented on dev; see `docs/plans/2026-10-issues/README.md`.
- [x] 2026-10-23 Dev installation renamed to `sms-dev` everywhere: directory `/opt/stacks/sms-dev`, compose project, containers, volumes
  (`sms-dev_*`, data copied), API image `sms-api:dev`, Authentik client/app/invitation flow/service account (`sms-platform-dev`), Backrest plan `sms-dev` (#64).
  The beta keeps `sms-beta` (directory, project, image `sms-api:beta`, Authentik `sms-beta*`).
- [x] 2026-10-23 Repository made private (for the CI runner, #45). Public again since 2026-12-20 as a new repository, see below.
- [x] 2026-10-23 Issue pictures moved to the branch `images`; all issues point there.

- [x] 2026-10-23 CI, release and deploy on a self-hosted runner on the VPS (#45): `ci.yml` green on the runner, manual `release.yml` and `deploy.yml` (target dev or beta, production later). See `deploy/README.md`, section CI.
- [x] 2026-10-23 First release `v2026.10.23+4` (workflow Release) deployed to the **beta** by the Deploy workflow on the user's request: database dump `~/backups/sms-beta/pre-update-20261023-154204.sql.gz`, 7 migrations (0036-0042), `provision` afterwards (the beta's `sms.config.yaml` lost the retired permission `lists.templates`; old file saved as `~/backups/sms-beta/sms.config.yaml.before-2026-10-23`). The beta clone now sits on the tag (detached).
- [x] 2026-10-23 Round 2 planned: issues #73–#78 with pictures, plan `docs/plans/2026-10-round2/README.md` (for an implementer without context).
- [x] 2026-10-23 #78 Haushalte tab (`/mitglieder/haushalte`): households are created and edited there only; the member page shows them read-only.
- [x] 2026-10-23 #76 Registration can be opened and closed by hand (`events.registration_state`, `set_registration_state`); the deadline only closes automatically.
- [x] 2026-10-23 #77 Direct debit for an event (`event_debits`, `sepa_runs.event_id`, `/api/finance/event-debit`): the treasurer debits the fee of the registered members once the registration is closed; undo makes them unpaid again.
- [x] 2026-10-24 #97 Authentik flows inside the app: name/e-mail/password/second factor (authenticator app, recovery codes) in Mein Konto after confirming with the password, registration, password reset and invitation as public pages; run by sms-api (`flows.js`), plan `docs/plans/2026-10-authentik-flows/`. Security keys stay at Authentik (the browser binds them to its address).
- [x] 2026-10-26 Round 3 on dev (#103–#111, #120, #123): maskable app icon, free direct debit (#104), three-dot menu on the member page, emergency contact cards, awards in general (#107, migration 0047: `kind`, `years`), attendance as bars, search centered, event cover parallax, one Dateien page (#123, 0048), storage choice in the app (#110, 0049, `deploy/storage-gateway.sh`; dev runs through the gateway, the beta still on `STORAGE_BACKEND=file`). Open: tutorial mode (#121).

- [x] **2026-10-30** Remote branches `supabase-migration` and `claude-session` deleted from the working repository (they survive only in the
  archive `sms-archiv`, which is frozen).
- [x] **2026-10-30** Leftovers of the dev rename removed: containers `sms-*-1`, volumes `sms_*`, image `sms-api:local`, Authentik user
  `sms-platform` (checked again 2026-12-29: none left). Old Backrest snapshots of the plan `sms` age out by retention.
- [x] #29 in-app forms for account data: done with #97 (Authentik flows inside the app, 2026-10-24).
- [x] 2026-10-24 #75 Changelog: `CHANGELOG.md`, page `/aenderungen`, Release workflow writes the version section (own commit on `main`), beta deploy needs an entry.
- [x] 2026-10-24 #73 Hooks: configurable mail/push notifications (`hooks`, `app.notify_fundsache()`, `sms-api/src/hooks.js`), first area Fundsachen.
- [x] 2026-10-24 #74 Announcements on the start page (`announcements`, permission `announcements.write`, event dialog switch). Round 2 is complete on dev.
- [x] 2026-10-26 Beta on `v2026.10.26+12` (round 3 incl. #110 storage in the app; the beta still has `STORAGE_BACKEND=file`, gateway not set up there).
- [x] 2026-10-26 #126 search button 1.6 times wider; #121 introduction: tour by role (`utils/tour.ts`, `TourOverlay.vue`), checklist "Los geht's" on the start page, state per login in `onboarding` (migration 0050), Einstellungen → Einführung wiederholen. e2e spec 32; the other specs set `sessionStorage sms-no-tour` (lib.mjs) so the offer does not cover the pages.
- [x] 2026-10-26/27 Round 4 (dev only, migrations 0050-0053): #121 introduction (tour + checklist, `onboarding`), #126 search width, #129/#130 masonry on Fundsachen/start page + tile spacing, #131 global tooltips (`GlobalTooltip.vue`, test: every icon button has a label), #132 route sheet, #133 "Für mich / Als Haushalt" (`session.mode`, localStorage per login), #134 calendar views (list/day/3 days/week/month), #135 short date ranges, #137, #138 "Meine Anmeldungen", #142 photo consent by use (website = `photo_consent`, `photo_consent_social`, `photo_consent_print`), #141 files per member (bucket `documents`, encrypted by sms-api, tags in Organisation, rights `documents.read/write`), #143 signature at registration (`registration_signatures`, right `signatures.read`). **The beta needs `documents.write`/`signatures.read` in its `sms.config.yaml` (Stammesführung) and `provision` after the next deploy; nothing of this is on the beta.**
- [x] 2026-10-29 #157 Event payments as a table: method (direct debit/transfer/cash), date, note, sums, bulk marking (migration 0054, `EventPayments.vue`, dev only).
- [x] 2026-10-30 Beta on `v2026.10.30+1` (#157, #159, #161-#166, migrations 0054-0056); Backrest plans `sms-beta`/`sms-dev` also cover the gateway volumes.
- [x] 2026-11-01 #180 cover fills its banner on phones (v-img `max-height: none`), #181 place on the gallery page not underlined, #182 an event keeps only its topmost groups (migration 0057: triggers on `event_groups`, tidy-up on group moves; dialog shows subgroups as included). e2e 38, 39 (dev only).
- [x] 2026-11-01 Beta on `v2026.11.1+4` (#180-#182, migration 0057), deployed on request.
- [x] 2026-11-09 #190-#195 on dev (not on the beta; migrations 0058-0060): #190 registered events leave "Offene Anmeldungen"; #192 breadcrumbs above the page title on wide screens (`utils/crumbs.ts`); #194 mail group choice in group colors (`GroupSelect.vue`); #193 profile and group picture per group (`groups.photo_path`/`banner_path`, bucket `avatars` under `<org>/groups/<group>/`); #195 Organigramm (`org_positions`, `org_chart()`, tab + read-only page `/organigramm`, pages now at `/mitglieder/*`); #191 Rollentausch for administrators (header `x-sms-view-as` / claim `view_as`, `app.view_as_key()`, only believed for real administrators; session store `viewAsInfo`). #202 e2e specs 07/08 repaired. Full e2e run green except those two (now fixed); new specs 40-44.
- [x] 2026-11-09/10 #205 signature at registration can be switched off; #207 Mein Verlauf under Mein Konto; #209/#214 calendar search, table and
  filters; #210 masonry on the start page no longer jumps; #215 start page fab menu; #217 Mails with tabs and a table; #218 breadcrumbs with a
  house icon; #223 group choice indented and colored everywhere; #224 push for announcements by switch.
- [x] 2026-11-13 Security round (archive #230, #236, #241, #250-#255): "Ansehen als" only restricts, CSV export defuses formulas, photo files fixed
  after upload, group leaders add only visible persons, mail attachments and push addresses checked, role rights only within one's own,
  newsletters locked after approval, sms-api image by digest without npm.
- [x] 2026-11-14/15 Feedback button, tickets and the role Entwickler (#268, #271); show-password button (#270); notification center (#273);
  Website-API with API token (#275) and consent + name form for the website in Mein Konto (#276); the Hugo homepage reads it.
- [x] 2026-11-23 Offline (#283-#285): the app starts without internet, Fahrtenmappe for leaders (passkey only), attendance and incidents offline.
- [x] 2026-11-24/25 Kassenbuch in 15 steps (#302-#315: accounts, bookings with splits, receipts, four-eyes approval, year-end, budget,
  recurring bookings, expense refunds, fees, bank statements, receipt export, cash report) and merged with Finanzen (#332); beta update script
  updates every service and waits for the health check (#300).
- [x] 2026-11-26 Second security round (#227, #228, #230, #231, #243, #246): file types and sizes checked in Storage, invitations instead of
  e-mail matching to link a login, checks on other people's logins, Rollentausch in the log, storage target only for platform admins, files
  of events and galleries follow their visibility; police certificate as an inspection record instead of a file (#337).
- [x] 2026-12-09 to 2026-12-18 Packages and Vuetify 4.4.0 (#346); health data only where needed (#248); former members lose access after a
  grace period (#247); privacy templates match the behaviour (#254); public registration protected against abuse (#249); sign-out revokes
  tokens, CSP as Report-Only (#237); own signing key, audience check, separate role passwords (#239); flow runner counts failures (#238, client IP
  passed to Authentik); key rotation covers signatures and documents (#240); own registration flow and waiting group per installation (#234).
  Beta on `v2026.12.18+1`, the last release of the old repository.
- [x] 2026-12-20 **New public repository** `Stamm-Silberfuechse/sms` under the EUPL-1.2, one first commit without history (gitleaks clean); the
  old one is the private archive `sms-archiv` (issues, PRs, pictures). Open issues re-created (#4-#18). Both clones point at the new origin;
  the runner is registered to the new repository. Only the user may start `release.yml`/`deploy.yml`.
- [x] 2026-12-21 to 2026-12-23 Retention periods for all data, automatic deletion on by default (#28); complete data export (#29); hardening
  (#35-#37: cancel instead of delete for direct debits, anon has no API function, Realtime only signed in); encryption v2 with keys per purpose
  bound to the row (#43); gender-neutral texts (#48); documentation with Material for MkDocs at docs.sms (#49); sign-in with Google (#50,
  switched on 2026-12-23); Kassenbuch in eight areas (#56); Google Calendar copies (#57, #59); account avatar (#61). Beta deployed with each
  release on request (`v2026.12.21+3` … `v2026.12.23+10`).
- [x] 2026-12-26 to 2026-12-28 Videos in galleries and the live feed (#65, #73, #74); every event as a hook through the notification center (#66,
  #72); releases as a package and image, installs with `sms-update` (#77); bank statement import (#78); audit re-check over HTTP and the
  Authentik login lock after five failures (#79, #81); imprint and privacy notice from the organization's details, published with the
  documentation from the app (#87-#99); log size limits and shortened IP addresses (#90). Beta on `v2026.12.28+4` (current).
- [x] 2026-12-28/29 On dev, not on the beta yet: three-dot menu instead of the bell (#109), lists like the log (#111), phone header (#113), mail
  falls back to the server settings (#115), dark mail templates (#116), **CI on GitHub's runners** with pinned actions (#119; the self-hosted
  runner only for release/deploy, started on demand), **second factor for other people's health and bank data** (#118: users without one lose
  that access on the beta after the next deploy), seven e2e specs repaired (#121), erase health data after withdrawn consent (#125), sign-out
  everywhere in the log (#126), mail settings grid (#127).
- [x] 2026-12-29 DNS record `sms-dev` deleted at IONOS by the user; the redirect to `dev.sms` is gone from the Caddyfile (#130).

## Still open

- [ ] Beta: CSP still Report-Only (dev enforces it since 2026-12-29); legal details, publishing the docs to docs.sms and the SMTP server are
  entered in the beta's app by the user; Website-API on the beta (#17).
