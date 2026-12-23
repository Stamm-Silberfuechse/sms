# Later (not planned yet)

Things the user wants eventually, with the design notes worth keeping. Each open item has a GitHub issue; move it into a plan
under `docs/plans/` when it's time. Last checked 2026-10-29.

## Data protection: open items

What the organization still has to do (key copy, privacy notice, AV contracts, consent forms, ...) and the open
technical points: `docs/plans/2026-10-gdpr/follow-up.md`. Organizational tasks, not issues.

## GitHub releases and one-command installs (#175)

Partly done: the Release workflow (tag + notes from `CHANGELOG.md`) and the Deploy workflow exist (#45, `deploy/README.md` "CI").
Open, parked on 2026-10-20 ("really is in the way during development"): Docker images (API, app, tools with migrations) + a compose
package; on the VPS `sms-update latest` installs or updates with backup, migrations, health check and rollback. Full plan:
`docs/plans/later-releases/` (design, steps R1–R8, and the GitHub setup checklist). Do not start before the user says so.

## Google Drive as storage (#177)

The choice exists in the app (Verwaltung → Organisation → Speicher, #110; `deploy/storage-gateway.sh`; dev and beta run through the gateway).
Google Drive itself is still untested, waiting for the service account and the Shared Drive from the user; see `deploy/README.md`.

## Face recognition (#176)

Plan in `docs/media-and-faces.md`; tagging and the consent-based decision exist, the recognition worker does not.

## Google Calendar sync (#178)

The Google Calendar functions of the old app: the code is to come from the user.

## Done (kept for the record)

- Videos in galleries (#4, archive #174): built 2026-12-23, see `deploy/README.md` "Videos in galleries".

- SMTP: the mail server is set per organization in the app; the beta sends real mail, dev stays in dry-run.
- Firestore import: the import format `sms-import/1` and the loader exist (`deploy/IMPORT.md`); dev holds placeholder data only. Loading the
  real Firebase data into a production installation is a task for the day of the switch, not an issue.
