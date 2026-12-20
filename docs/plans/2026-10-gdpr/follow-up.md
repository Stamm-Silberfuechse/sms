# Data protection round: summary and open items (2026-10-21)

Notes to pick up later. What was built is in `README.md` (this folder) and in detail in `docs/privacy.md`.
Commits: `da75544` (sms, branch `supabase-migration`), `42a17c5` (`/opt/stacks`: Caddy headers, server notes).

## What was built

- **Encryption** of health and bank data, diet/allergies/answers of registrations and SEPA files: AES-256-GCM per
  value in sms-api (`deploy/api/src/vault.js`), key `DATA_KEY` in `deploy/.env`, never in the database. The database
  refuses clear text (`sealed` check constraints). Reading and writing only through `/api/sensitive/*`, as the user (row-level security
  decides). No endpoint decrypts a value it is handed.
- **Existing data:** 164 `person_details` rows encrypted with `sms-admin.py seal` (tables rewritten, constraints
  validated). The same command re-encrypts after a key change; `sms-admin.py import` encrypts on import.
- **Logs:** change history and Protokoll record only *that* a sensitive field changed, never the value; values
  already logged were removed. Viewing, exporting, changing such data is logged (Protokoll topic "Datenschutz").
  Deleting a person strips their values from the Protokoll.
- **Rights:** Datenauskunft button on member pages, "Meine Daten herunterladen" on Mein Konto (JSON, decrypted).
- **Verwaltung → Datenschutz:** encryption status and key id, privacy notice / imprint links, contact person,
  retention (health 3 / bank 14 / registrations 3 months by default), what is due, "Jetzt löschen", optional nightly
  automatic deletion (off).
- **Public registration:** separate explicit consent for diet/allergies (stored with time); privacy links on public pages.
- **Third parties / transport:** map tiles through sms-api (OpenStreetMap never sees visitors' IP addresses); HSTS and security
  headers on sms-dev.
- **Docs:** `docs/privacy.md` (technical + operator checklist), German templates in `docs/privacy/`.
- **Tests:** 344 pgTAP, 81 Vitest, 43 API, 23 browser specs (new: `23-privacy`), all passing together.

## To do (the user / the organization)

- [ ] **Copy `DATA_KEY` out of `sms/deploy/.env` into a password manager** (outside the server). Without it,
      health and bank data are lost, backups included. Check the copy against the key id shown under
      Verwaltung → Datenschutz.
- [ ] Also keep the Backrest/restic repository password outside the server (the `sms` plan holds `.env` with the
      key and the DB dump together).
- [ ] Write the Datenschutzhinweise (template `docs/privacy/datenschutzhinweise-vorlage.md`), publish them on the
      website, enter the link under Verwaltung → Datenschutz.
- [ ] Enter the Impressum link and the contact person for data protection there.
- [ ] Verzeichnis von Verarbeitungstätigkeiten (template `docs/privacy/verarbeitungsverzeichnis-vorlage.md`).
- [ ] Data processing agreements (Art. 28 GDPR, AV-Verträge): Hetzner (server), IONOS (mail), the backup storage (Nextcloud
      dem Nextcloud-Server), Google if Drive storage is ever switched on.
- [ ] Membership form: explicit consent for health data (Art. 9) and photos, separately; from parents for children
      under 16. Keep the signed forms.
- [ ] Commit leaders, Kasse and Stammesführung to confidentiality.
- [ ] Decide the retention periods and whether to switch on automatic deletion (Verwaltung → Datenschutz). Give
      former members a leaving date (`member_until`); without it they are never due.
- [ ] Consider a data protection impact assessment (health data of children) and whether a data protection officer
      is needed (§ 38 BDSG: 20+ people regularly processing data).
- [ ] Have the templates checked (e.g. by the data protection people of the scout federation): they are not legal advice.

## Open technical points

- **Server level:** no full-disk encryption on the Hetzner VPS; no host firewall yet (ufw or Hetzner Cloud
  Firewall for 22/80/443 only, see `/opt/stacks/CLAUDE.md`, open issues).
- **Old backups:** Backrest snapshots from before 2026-10-21 contain the database dump with clear-text health/bank
  data. It's Faker placeholder data, so nothing real; they age out with the retention (12 months) or can be
  forgotten earlier.
- **Two-factor sign-in:** consider requiring it for roles with access to health/bank data (Authentik policy).
- **Content Security Policy:** not set yet (Vuetify inline styles and mail previews need care); the other security
  headers are in place.
- **Free-text fields** (registration comment, notes, `persons.custom` general fields) are not encrypted; health
  information belongs in the health section, not in these.
- **Fee records and SEPA files** are kept until deleted by hand (§ 147 AO retention); no automatic deletion for them.
- **Withdrawn health consent of a registration:** organizers clear the values by hand; no button for it yet.
- **Production:** when the real instance (not sms-dev) is set up, it gets its own `DATA_KEY` (`generate-env.py`), the
  Caddy security headers and `sms-admin.py seal` after the first migration run.
- Polish carried over from the previous round: mail settings grid alignment ("Benutzername" field taller),
  "Sign out everywhere" not in the activity log, fixed SEPA bank field keys.
