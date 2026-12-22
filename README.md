# SMS – member platform for scout groups

A web app for running a scout group (or several): members and their families, groups and their
leaders, events with cover images, trip reports and a live feed for long trips, places on OpenStreetMap and registration (public link, also for families without
an account; attendance afterwards), Halstücher (awards with stages), newsletters in MJML templates,
a Chronik with photos and capture times, lost and found. Every member sees their own history (groups, events, Halstücher); it stays
with them, also when a child moves out of the family. Roles have read/write permissions per area. A change history shows who changed which field and when, and an activity log
lists every action for the administration. Logins are managed in the app (approve, block, roles); each organization has its own color palette for light and dark mode.
The Kassenwart collects yearly fees by SEPA direct debit; leaders build and export member lists (PDF, Excel, CSV).
Health and bank data are stored encrypted (the key never reaches the database), every access to them is logged, and
members can download all their data; see [`docs/privacy.md`](docs/privacy.md) for the GDPR side.
Files can live on the server or in a Google Shared Drive. Built for the Stamm Silberfüchse, usable by any
organization: everything specific to one organization lives in a config file.

- **Frontend:** Vue 3, Vuetify 4, Pinia (`src/`); German UI.
- **Backend:** a slimmed-down self-hosted Supabase (Postgres with row-level security, PostgREST,
  Realtime, Storage), see [`deploy/README.md`](deploy/README.md).
- **Login:** [Authentik](https://goauthentik.io) is the only identity provider. The app signs in
  with OIDC (PKCE), and the database verifies Authentik's tokens directly. Roles are Authentik
  groups; parents act for their children without separate accounts.

## Layout

| Path | What |
|---|---|
| `src/` | the app: `pages/`, `components/`, `stores/` (session, organization data), `plugins/` (auth, supabase, vuetify) |
| `deploy/` | backend stack (`compose.yaml`), database migrations and tests, `sms-admin.py` (migrate, provision, import, test), `build-frontend.sh` |
| `deploy/IMPORT.md` | import format for an organization's data |
| `docs/` | documentation at https://docs.sms.stamm-silberfuechse.de (Material for MkDocs: `docs/mkdocs.yml`, pages in `docs/seiten/`, built by `deploy/build-docs.sh`) |
| `docs/privacy.md` | data protection: encryption, keys, logs, retention, rights; operator checklist; German templates in `docs/privacy/` |
| `docs/media-and-faces.md` | photos, publishing with consent; plan for face recognition and S3 storage |
| `docs/TODO.md` | things for later (videos, Drive, face recognition, imports) |
| `docs/plans/` | implementation plans (done: `2026-10-chronik/`, `2026-10-accounts-media/`, `2026-10-admin-round/`, `2026-10-mail-finance-lists/`, `2026-10-gdpr/`, `2026-10-beta/`; parked: `later-releases/`: GitHub releases and installs) |
| `admin/faker_factory/` | placeholder data generator |
| `.claude/skills/sms-design/` | design system (colors, typography, components, wording) |

## Development

The app reads its runtime settings from `/config.json` (written by the deployment). For local
development put one into `public/config.json` (git-ignored), e.g. from a running installation:
`python3 deploy/sms-admin.py frontend-config > public/config.json`, then

```
yarn install
yarn dev        # http://localhost:3000 (allowed as redirect URI in the example Authentik blueprint)
yarn build      # type check + production build into dist/
```

Deploying: `deploy/build-frontend.sh <web root>` builds in a container and publishes atomically.

**Checks:** `scripts/check.sh` runs ESLint (app, sms-api, browser tests; `eslint-config-vuetify`),
ruff (Python: lint and format, `ruff.toml`), the type check, Vitest and the sms-api tests, all in
containers. CI runs the same on every push (`.github/workflows/ci.yml`). Enable the pre-commit hook
(lint) once per clone: `git config core.hooksPath .githooks`. Warnings count as errors; don't
silence a rule inline without a comment saying why. `yarn lint:fix` and `ruff format` fix what
can be fixed automatically.

## Lizenz

Veröffentlicht unter der [European Union Public Licence 1.2](LICENSE) (EUPL-1.2). Sie erlaubt die freie Nutzung, Änderung und
Weitergabe; Änderungen, die weitergegeben oder als Dienst angeboten werden, müssen unter einer kompatiblen Lizenz (u. a. GPL,
AGPL) ebenfalls im Quelltext verfügbar sein. Sicherheitslücken bitte vertraulich melden: [SECURITY.md](SECURITY.md).

Die Issues und Pull Requests der Zeit vor der Veröffentlichung liegen im privaten Archiv `sms-archiv`; Nummern wie `#234` im
Änderungsprotokoll vor `2026.12.20` beziehen sich darauf.
