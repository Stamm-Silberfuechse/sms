# Plan: Chronik, change history, live feed (October 2026)

Implementation plan for the next eight features, written to be carried out step by step by a
model or developer without further design work. Each feature has its own file with the data
model, access rules, UI, wording, tests and acceptance criteria. Read this file first.

| # | File | Feature | Size |
|---|---|---|---|
| 1 | [01-page-title.md](01-page-title.md) | Page titles align with the content | S |
| 2 | [02-household-card.md](02-household-card.md) | One "Haushalt" card on the member page | S |
| 3 | [03-member-photos.md](03-member-photos.md) | A member's photo page, linked next to the member's chips | M |
| 4 | [04-change-history.md](04-change-history.md) | Who changed which field when (members, events, photos), shown in a dialog | L |
| 5 | [05-photo-metadata-chronik.md](05-photo-metadata-chronik.md) | Photographer, capture time; galleries as a "Chronik" with filters and sorting; per-calendar/event Chronik switch | L |
| 6 | [06-fahrtenbericht.md](06-fahrtenbericht.md) | Fahrtenbericht (trip report) on events | S |
| 7 | [07-live-feed.md](07-live-feed.md) | Live feed with likes for long trips | L |
| 8 | [08-event-cover.md](08-event-cover.md) | Cover images for events | M |

## Order and commits

Do them in this order; each numbered item is **one commit** (two for 4, 5 and 7: database first,
then UI), deployed and tested before the next:

1. 01 page title, 02 household card (UI only, one commit each)
2. 04 change history: migration `0018_audit_log.sql` + RPC, then the dialog. It comes early
   because 05–08 add columns whose changes should be logged from the start.
3. 08 event cover (05 and 06 show it)
4. 06 Fahrtenbericht (05's Chronik shows it)
5. 05 photo metadata + Chronik, steps 5a–5d
6. 03 member photos page (uses the photo metadata of 05)
7. 07 live feed (uses covers, photos and push)

Migrations are numbered in the order they're written: 0018 audit log, 0019 event cover,
0020 report, 0021 photo metadata + chronik, 0022 account names (done), 0023 member photos, 0024 live feed. (Videos: later,
no migration planned now.) If an order changes,
renumber; never edit a migration that was already applied (`app.schema_migrations`); write a
new one instead.

## How this codebase works (must-read for the implementer)

- **Repo:** `/opt/stacks/sms-dev`, branch `supabase-migration`. Never push to `main`. Push with
  `git -c credential.helper= -c 'credential.helper=!gh auth git-credential' push origin supabase-migration`.
  Commit identity: the author of commit `a6d4cbc` (`git log -1 --format='%an <%ae>' a6d4cbc`).
  End commit messages with the two attribution lines the session gives.
- **Never print secrets.** Never `cat`/`grep`/`sed` any `.env` file. To read one value in a
  script, use a Python line split (see `e2e/run.sh` usage in the session notes:
  `python3 -c "for l in open('/opt/stacks/authentik/.env'): ..."`), never echo it.
- **No Node on the host.** Everything runs in containers:
  - `scripts/check.sh` – ESLint, ruff, type check, Vitest, sms-api tests (must pass before every commit; the
    pre-commit hook runs the lint part automatically).
  - `cd deploy && python3 sms-admin.py migrate` – apply migrations; `python3 sms-admin.py test` – pgTAP.
  - `deploy/build-frontend.sh /opt/stacks/caddy/site/sms-dev` – build and publish the app.
  - `deploy/build-api.sh` – rebuild and restart sms-api.
  - `AUTHENTIK_ADMIN_TOKEN=… e2e/run.sh [spec]` – browser tests (creates and deletes its own accounts and data).
- **Style:** match the surrounding code. Vue SFCs: `<script lang="ts" setup>` indented by 2,
  Vuetify 4 components, German UI text, English code comments (short, "why" not "what").
  `eslint --fix` is allowed and expected (it's the enforced style); never disable a rule inline
  without a comment saying why. Python: ruff (`ruff.toml`).
- **Design system:** `.claude/skills/sms-design/SKILL.md` (load it before UI work). Key points:
  `PageTitle` at the top of every page, `v-container max-width="1460"`, cards `variant="flat"`,
  `FormDialog` for every form dialog, `confirm()` for confirmations, `useNotify()` for feedback,
  `MasonryGrid` for the member page, `autofocus` from `utils/device` (desktop only).
- **Database conventions** (see existing migrations):
  - every table has `organization_id`; foreign keys are composite `(organization_id, id)`;
  - row-level security on every table, policies named `read`, `write`, `add`, `edit`, `remove`;
  - permission checks with `app.can(org, '<area>.<read|write>')` (write includes read through
    `app.expand_permissions`), family via `app.can_act_for(person)`, leaders via
    `app.leads_person(person)` / `app.led_group_ids()`;
  - security definer functions with `set search_path = ''`, fully qualified names;
  - functions only called by other functions or triggers are revoked from
    `anon, authenticated, public` and added to the revoke list in `deploy/db/grants.sql`;
  - new permissions: add the key to `app.permission_keys()` in a new migration (restate the whole
    list), to `src/types/db.ts` (`Permission`), to `src/utils/permissions.ts` (`AREAS`, so the role
    matrix shows it), to the roles in `deploy/sms.config.yaml` **and** `deploy/sms.config.example.yaml`,
    then run `sms-admin.py provision` (needs the Authentik token; it resets role permissions from the config).
- **Tests are part of every feature:** pgTAP file in `deploy/db/tests/` for access rules and
  triggers (rolled back, see `photo_tags.test.sql` as a model), Vitest for pure functions in
  `src/utils/*.test.ts`, node tests in `deploy/api/test/` for API code, and one e2e spec per
  feature in `e2e/` (see `10-photo-tags.mjs`). Extend `e2e/accounts.py` cleanup for any new
  table that tests write into (delete by `created_by in ({e2e})` and by `E2E` titles).
- **Docs to update with every feature:** `deploy/README.md` (data model, access, API table),
  `README.md` (feature list, one line), `e2e/README.md` (spec table), the design skill when a new
  reusable component appears, and the server notes `/opt/stacks/CLAUDE.md` (test counts, feature
  line, migration log; that repo is pushed to its own `main`).
- **Placeholder data only:** the dev database holds Faker data plus one real photo
  ("Elternabend" gallery) of the user; never delete or change real data.

## Definition of done (every feature)

1. Migration applied (`python3 sms-admin.py migrate`), all pgTAP tests pass (`python3 sms-admin.py test`),
   including the feature's new test file.
2. `scripts/check.sh` passes (ESLint, ruff, type check, Vitest, sms-api tests).
3. App and API deployed (`deploy/build-frontend.sh /opt/stacks/caddy/site/sms-dev`, `deploy/build-api.sh`
   if the API changed), the **whole** e2e suite passes (`e2e/run.sh`), the test data is cleaned up
   afterwards (no `E2E` rows left; check with a quick `select count(*)` on the touched tables).
4. Screenshots of the new UI at 1400 px and 390 px checked by looking at them (`e2e/out/shots`);
   no horizontal scrolling on phones; dark mode readable (`SCHEME=dark e2e/run.sh review`).
5. Docs updated (see above), committed with a message that says what and why, pushed.

**CI:** `.github/workflows/ci.yml` exists in the working tree but is not committed: the GitHub
token on the server lacks the `workflow` scope. Once `gh auth refresh -h github.com -s workflow`
was run on the server, commit and push it on its own ("CI: lint, type check and unit tests on
every push"). Leave the file uncommitted until then (don't `git add -A` it by accident: commit with
`git add -A -- . ':!.github'`).

## Permissions added by this plan

| Key | Meaning | Roles (config) |
|---|---|---|
| `feed.write` | write posts in event live feeds | admin (all), stafue, fuehrungsrunde |

Everything else reuses existing permissions (`events.write`, `galleries.write`, `faces.*`,
`persons.*`, `health.*`, `bank.*`).

## Decisions (answered by the user, 2026-10-20)

1. **Live feed readers:** only the **families of participants and the participants** (plus writers
   with `feed.write`), not all members. "Participants" = registered for the event, or member of one of
   the event's groups (including subgroups); "families" = their guardians. See 07 for the rule.
2. **Feed notifications:** families of participants are subscribed automatically; everyone can unsubscribe. As planned.
3. **Chronik membership is configurable:** every **calendar** has a setting "In der Chronik anzeigen" with a
   default (on/off) for its events; every **event** can override it (use calendar default / yes / no). Weekly group
   meetings are therefore handled by turning their calendar off, no special rule for series. See 05c.
4. **Videos are postponed.** Not part of this work. Kept as a later to-do in `docs/TODO.md` and in
   step 5e of file 05 (marked "later, not now"); do not build or prepare columns for it.
5. **Likes:** everyone who can see a post sees the count; only writers see the names. As planned.
