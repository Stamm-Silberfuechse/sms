# Later (not planned yet)

Things the user wants eventually, with the design notes worth keeping. Each open item has a GitHub issue; move it into a plan
under `docs/plans/` when it's time. Last checked 2026-10-29.

## Data protection: open items

What the organization still has to do (key copy, privacy notice, AV contracts, consent forms, ...) and the open
technical points: `docs/plans/2026-10-gdpr/follow-up.md`. Organizational tasks, not issues.

## Videos in galleries (#174)

Decided on 2026-10-20: postponed, not part of the Chronik plan (`docs/plans/2026-10-chronik/`). Notes:

- Keep videos as uploaded (no transcoding), show a poster frame; up to ~500 MB per file.
- Raise `FILE_SIZE_LIMIT` of the storage service (now 50 MB) and use **resumable uploads** (TUS endpoint of
  storage-api, `/storage/v1/upload/resumable`, `tus-js-client`), so a broken connection on a camp resumes.
- `gallery_photos`: `kind` ('photo' | 'video'), `duration`, `mime_type`; `path` = original file,
  `thumbnail_path` = poster JPEG (a frame at ~0.5 s drawn to a canvas).
- Capture time of MP4/MOV: `mvhd` box inside `moov` (`creation_time`, seconds since 1904-01-01 UTC, 0 = unknown →
  fall back to the file date); the box can be at the end of the file, so read the head and the tail.
- Tagging and publishing rules apply like for photos (tag on the poster frame); the public page only shows
  videos that are public by the same rules.
- Range requests work with the local file storage; with Google Drive as storage they don't (the whole file
  loads first), see `deploy/README.md` "Google Drive als Speicher".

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

- SMTP: the mail server is set per organization in the app; the beta sends real mail, dev stays in dry-run.
- Firestore import: the import format `sms-import/1` and the loader exist (`deploy/IMPORT.md`); dev holds placeholder data only. Loading the
  real Firebase data into a production installation is a task for the day of the switch, not an issue.
