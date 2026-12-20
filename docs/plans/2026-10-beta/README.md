# Beta phase with real users (2026-10-21)

Request: a beta with real users and a little mock data, low resource use; names `beta.sms.stamm-silberfuechse.de` (invited users, real
mail from day one) and `dev.sms.stamm-silberfuechse.de` (development, switched on and off). Also: fix "Approve" on a registration.
Details of the setup: `deploy/README.md`, "Several installations on one host".

## Done

- **Approve fix** (`21812fa`): a login that never signed in to the app had no `accounts` row, so linking it to a member failed after the
  login had already left the pending group. Now the database step comes first (accounts row, link), then the group; the same member
  and login again is accepted. API test + e2e spec 19 (approve with a member).
- **Second installation** next to the first (compose project, image, ports, invitation flow from `.env`); `/opt/stacks/sms-beta`
  is a clone of the repository, started with `generate-env.py`, `migrate`, `provision`; a small mock data set (16 households, 32
  persons, addresses `@example.invalid` so nothing real is ever mailed). Health and bank data of the import are encrypted.
- **Authentik:** provider/app `sms-beta` with its own signing key, group "SMS Beta Nutzer", invitation flow `sms-beta-invitation`.
- **DNS/Caddy:** `beta.sms` and `dev.sms` (set by the user) with certificates; dev moved to `dev.sms`, `sms-dev` redirects; snippet `(sms)` for both; **Backrest:** plan `sms-beta` (db dump, `.env`, files volume), dev plan tolerates dev being off.
- `deploy/update.sh` (backup, pull, build, migrate, check), guards (no e2e, no `import --replace` outside development), stage "Beta".

- Checked on the beta with throwaway logins (deleted again): sign-in, mock data visible, role claim, invitation → password → first sign-in
  links the member, and tokens of dev/beta are refused by the other (401). The invitation path also taught two fixes: sms-api now
  checks the token audience of its own client id (`OIDC_CLIENT_ID`), and a failing mail server no longer fails an invitation.

- **Follow-up (same day):** the tester group is now "SMS Dev Testzugang"; each installation has its own service account, invitation
  flow and access group (config keys `service_account`, `invitation_flow`, `access_group`); approving a registration, giving a role and
  linking a login grant app access automatically.

## Open

- The old DNS record `sms-dev` can be deleted at IONOS (it redirects to `dev.sms` for now).
- Swap file for the host (needs sudo, see the summary of the session).
- SMTP password of the beta: Verwaltung → Organisation → Mail (until then invitations show the link to copy).
- Real members into the beta: add persons (or import), invite them; the mock data can be deleted once it's no longer needed.
- ~~Self-registered logins that are approved in the beta got no app access.~~ Done: approving, giving a role and linking a login add the
  installation's access group (see `deploy/README.md`); tested on the beta with throwaway logins.
