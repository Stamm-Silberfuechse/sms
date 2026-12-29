# Later (not planned yet)

Things the user wants eventually, with the design notes worth keeping. Each open item has a GitHub issue; move it into a plan
under `docs/plans/` when it's time. Last checked 2026-12-29. Issue numbers refer to `Stamm-Silberfuechse/sms`; "archive #N" to `sms-archiv`.

## Data protection: open items

What the organization still has to do (key copy, privacy notice, AV contracts, consent forms, ...) and the open
technical points: `docs/plans/2026-10-gdpr/follow-up.md`. Organizational tasks, not issues.

## Google Drive as storage (#7, archive #177)

The choice exists in the app (Verwaltung → Organisation → Speicher, #110; `deploy/storage-gateway.sh`; dev and beta run through the gateway).
Google Drive itself is still untested, waiting for the service account and the Shared Drive from the user; see `deploy/README.md`.

## Face recognition (#6, archive #176)

Plan in `docs/media-and-faces.md`; tagging and the consent-based decision exist, the recognition worker does not.

## Done (kept for the record)

- Videos in galleries (#4, archive #174): built 2026-12-23, see `deploy/README.md` "Videos in galleries".
- GitHub releases and one-command installs (#5, archive #175): built 2026-12-27; every release carries a package and the sms-api image,
  `sms-update install|update` installs or updates with backup, migrations, check and rollback (`docs/seiten/betrieb/updates.md`).
- Google Calendar (#8, archive #178): built 2026-12-23 as copies of SMS calendars into shared Google calendars, plus importing old Google
  events (`docs/seiten/verwaltung/organisation.md`).

- SMTP: the mail server is set per organization in the app; the beta sends real mail, dev stays in dry-run.
- Firestore import: the import format `sms-import/1` and the loader exist (`deploy/IMPORT.md`); dev holds placeholder data only. Loading the
  real Firebase data into a production installation is a task for the day of the switch, not an issue.
