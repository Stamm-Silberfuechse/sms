# Data protection (DSGVO / GDPR)

What the platform does to protect personal data, how the encryption works, and what an organization running it still
has to do itself. Software can't make an organization compliant on its own: the records of processing, contracts with
processors and the privacy notice are the operator's job. Templates for those (German) are in `docs/privacy/`.

## What is stored, and who sees it

| Data | Who sees it | Stored |
|---|---|---|
| Member records (name, birthday, contact, membership, groups, households) | the member administration (`persons.read`), group leaders for their groups, the family | database, row-level security |
| **Health data** (allergies, medication, diet, ... as configured), emergency contacts | the family, leaders of the person's groups, `health.read`; for trips people the Stammesführung names at the event (read only, until 7 days after it ends) | **encrypted**; emergency contacts with row-level security |
| **Bank data** (account holder, IBAN, BIC, mandate) | the family, `bank.read` (Kasse) | **encrypted** |
| Diet, allergies, answers of event registrations | the registering family, whoever manages the event's registrations | **encrypted** |
| SEPA files (IBANs, names) | `fees.read` | **encrypted** |
| Photos | per photo consent and tags, see `docs/media-and-faces.md` | storage |
| Change history (`audit_log`) | per section, like the data | without values of encrypted data |
| Activity log (`activity_log`, Verwaltung → Protokoll) | Administration (`log.read`), kept 365 days | without values of encrypted data |

Row-level security in Postgres decides every read and write of the app (see `deploy/README.md`); the tests in
`deploy/db/tests/*.test.sql` check it per role.

## Encryption of sensitive data (Art. 9, Art. 32)

- **Where:** in sms-api (`deploy/api/src/vault.js`), never in the database. The key `DATA_KEY` is only in sms-api's
  environment (`deploy/.env`); the database, its dumps and backups hold only ciphertext.
- **How:** AES-256-GCM per value (random 96-bit nonce, 128-bit tag, the tag length is checked); the value is JSON, so types
  survive. Stored as `enc:v2:<key id>:<base64 of nonce | tag | ciphertext>` (#12). The additional authenticated data binds
  each value to its organization, section, field **and row** (a member's health and bank data to the person, a
  registration's diet, allergies and answers to the registration, an incident to the incident; SEPA files, signatures and
  documents to their run, submission or file), so a value copied to another field, organization or person fails to
  decrypt. The key is derived from `DATA_KEY` with HKDF-SHA256, one key per purpose (section) and organization; the key id
  (8 hex characters of a hash) tells which `DATA_KEY` a value needs and reveals nothing about it. Values of the older
  format `enc:v1:` (one SHA-256 key, bound to organization, section and field only) stay readable until
  `sms-admin.py seal` moved them to v2. Taking a registration over as a member re-encrypts diet and allergies for the
  person (sms-api, `POST /api/sensitive/registrations/:id/to-member`). The secrets the app stores (SMTP password, storage
  credentials, `SETTINGS_KEY`) are bound to their organization or purpose the same way (`v2:`).
- **Enforced by the database:** check constraints (`sealed`, `app.is_sealed`) refuse clear text in
  `person_details.data`, `event_registrations.diet/allergies/answers` and `sepa_runs.xml`, whoever writes. Logins cannot
  write those columns at all (trigger `app.guard_sealed_columns`): only sms-api, which marks its own writes, so nobody can
  copy a ciphertext into another row through the API.
- **Reading:** only through sms-api: `POST /api/sensitive/persons`, `POST /api/sensitive/registrations`, the SEPA
  download, the data exports. sms-api reads the rows *as the user* (row-level security applies) and decrypts. There is
  deliberately no endpoint that decrypts a value it is given, so stolen ciphertext can't be decrypted through the app.
- **Writing:** `PUT /api/sensitive/persons/:id/:section` (only configured fields), public registrations, SEPA runs.
  Unchanged values keep their ciphertext, so the history shows only real changes.
- **Searching/filtering** on encrypted values happens in the browser after decryption (lists), never in SQL.
- **Imports** (`sms-admin.py import`) encrypt health and bank values through the sms-api container before loading.

### A second factor for others' data (Art. 32)

Health and bank data of other people leave sms-api only when the sign-in had a second factor: Authentik writes `"mfa"` into the
token's `amr` claim, and sms-api checks it (`deploy/api/src/mfa.js`). The own data and the own household's (`app.can_act_for`) stay
open without one, so parents are not forced into a second factor. Without it, sms-api answers 403 with `code: mfa_required` and the
app offers to set one up (Mein Konto) or to sign in again (`prompt=login`). Covered: `/api/sensitive/*` (persons, writing them,
registrations, a person's Datenauskunft), the Fahrtenmappe and its incidents, the bank details of a claim, the SEPA file; the bank
import compares members' IBANs only then. `platform.authentik.require_mfa: false` in `sms.config.yaml` (then `sms-admin.py provision`)
switches it off.

### The key

- `generate-env.py` creates `DATA_KEY`. **Keep a copy outside the server** (password manager of the board): without it
  the encrypted data are lost, also in backups. Verwaltung → Datenschutz shows the key id to check a copy against.
- The Backrest plan `sms-dev` backs up `deploy/.env` (with the key) and the database dump in the same restic repository; the
  repository itself is encrypted with its own password. Whoever has both can read everything, so treat the restic
  password like the key.
- Without the key sms-api refuses to read or store sensitive data (503), and the database refuses clear text, so a
  missing key never leads to clear text being stored.

### Encrypting existing data, key rotation

```
cd deploy
python3 sms-admin.py seal
```

encrypts every value still in clear text and everything under an older key, validates the constraints, then rewrites
the tables (`VACUUM FULL`) so no old row versions with clear text stay in the data files, and runs a checkpoint so the
write-ahead log moves on. `migrate` reminds you when constraints are not validated yet (after the migration that
introduced them). Run it after sms-api is up with the new code.

Key rotation (e.g. after the key may have leaked):

1. In `deploy/.env`: move the current value to `DATA_KEY_OLD`, put a new random value into `DATA_KEY`
   (`python3 -c "import secrets; print(secrets.token_urlsafe(32))"` written straight into the file, never printed).
2. `docker compose up -d api`, then `python3 sms-admin.py seal` (re-encrypts everything with the new key: health and bank data,
   registrations, SEPA files, the drawn signatures and the stored documents of the members). `seal` also moves values of the
   old format v1 to v2; run it once after updating to the release with #12.
3. Remove `DATA_KEY_OLD`, `docker compose up -d api`; update the copy in the password manager.

Old backups still need the old key: keep it as long as those backups are kept (Backrest: up to 12 months).

## Logs without sensitive values (Art. 5 (1) c)

- The change history and the activity log record *that* an encrypted field was set, changed or removed
  (`{"sealed": true, "action": "changed"}`, for the activity log with the field names), never the value. Triggers on
  `audit_log` and `activity_log` mask them, whatever wrote the row.
- Reading health or bank data (member page, lists, registrations with their diet, allergies and answers, SEPA), exporting
  lists with such columns (reported only by who may read those sections), data exports (also the own one in Mein Konto)
  and deletions by retention are logged (Verwaltung → Protokoll, topic "Datenschutz"), so it stays traceable who
  accessed what (Art. 5 (2)).
- A SEPA run is deleted only within 7 days and while it is not booked in the ledger; later it is marked as cancelled
  with a reason and kept (§ 147 AO), until the retention of finance records removes it.
- Deleting a person removes the changed values from all activity log entries about them; who did what and when stays
  for the year the log is kept. Their change history is deleted with them.
- sms-api's own log (`docker logs sms-dev-api-1`) has request paths and ids, no bodies.

## Rights of the people concerned

- **Access (Art. 15) and portability (Art. 20):** "Meine Daten herunterladen" on Mein Konto (the login and every
  person it acts for) and the Datenauskunft button on a member page (family and member administration), as JSON with
  decrypted values: master data, health/bank data, emergency contacts, family, groups, history, Halstücher,
  registrations, attendance, fees, documents (file details), signatures (as images), photo tags, the change history,
  Führungszeugnis inspections and what Authentik stores about the login. Every export is logged.
- **Rectification (Art. 16):** the family edits its own data in the app; the rest the member administration.
- **Erasure (Art. 17):** deleting a person in the app deletes the record with health and bank data, emergency
  contacts, household and group memberships, history, Halstücher, attendance and documents, and the change history; fee
  entries stay without the person (accounting records, see below), the files go with the next storage cleanup (nightly). Photo tags
  lose the person (the photos stay), registrations for events keep the name as it was entered (the registration
  retention removes diet/allergies/answers; delete the registration if it has to go entirely). Logins are deleted in
  Authentik.
- **Withdrawing consent:** photo consent per person (photos stop being public at once); health data of a member: the
  family or a role with `health.write` deletes the whole section at once on the member page ("Gesundheitsangaben löschen",
  `DELETE /api/sensitive/persons/:id/health`, also values of fields no longer configured; one entry `sensitive.erase` in
  the log without values; emergency contacts stay, they have their own legal basis; #122); health data consent for
  registrations: the organizers clear the values.

## Storage limitation (Art. 5 (1) e)

Verwaltung → Datenschutz, settings in `organizations.settings.privacy`:

| Setting | Default | What goes |
|---|---|---|
| `health_months` | 3 | health data and emergency contacts of former members (status "Ehemalig"), months after `member_until` |
| `bank_months` | 14 | bank data of former members, months after `member_until` *and* after the last debit (SEPA rulebook: keep the mandate 14 months after the last collection) |
| `registration_months` | 3 | diet, allergies and answers of registrations, months after the event |
| `clearance_months` | 6 | records of the Führungszeugnis inspection, months after `member_until` |
| `contact_months` | 12 | name, email, phone and comment of whoever registered, and name/birthday of guests (no member), months after the event; the registration stays for the numbers |
| `signature_months` | 36 | drawn signatures under registrations, months after the event (proof of consent, regular limitation period) |
| `person_months` | 36 | the former member as a whole (with everything that belongs to it), months after `member_until` |
| `finance_years` | 10 | fee entries and SEPA files, years after the end of their year (§ 147 AO: 8 for vouchers, 10 for books) |
| `file_tags.retention_months` | none | documents of former members per tag (Verwaltung → Organisation → Dokument-Tags), months after `member_until` |
| `auto` | **on** | sms-api deletes what is due every night, then removes the files of deleted rows (documents, avatars, photos); off: "Jetzt löschen" on the page |

`public.retention_overview(org)` lists every kind with what is due, `public.apply_retention(org, kinds)` deletes it (one
entry in the activity log). "Ehemalig" needs a leaving date (`member_until`; the database refuses it without), so every
former member becomes due. When a person is deleted, its fee entries stay without the reference to it until
`finance_years` has passed. A login in Authentik is not deleted with the person (the service account may not delete users): Verwaltung → Zugänge
marks it "Person gelöscht" until the Authentik administration has removed it and it is marked as done there.

## Third parties and transport

- Everything is served over HTTPS by Caddy, with HSTS, `nosniff`, `X-Frame-Options: SAMEORIGIN`, a strict referrer
  policy and a permissions policy (sms-dev block of the Caddyfile).
- **Map tiles** come through sms-api (`/api/public/tiles/...`, cached a week), so OpenStreetMap never sees a visitor's
  address. Address search goes through sms-api to Photon (komoot) with only the search text.
- **Fonts and icons** are bundled; nothing is loaded from Google or other CDNs.
- **Web Push** goes through the browser vendor's push service (Google, Mozilla, Apple). Notifications (#63) carry a title, a
  short text and a link: the name of the object (a Fundsache, an event, a mail subject) and persons only as first name and
  initial ("Max M."); never health or bank data, file names of documents or the result of a clearance check. A hook recipient
  only gets notifications about objects their own access lets them see (row-level security as that login, or the event's
  permission for deleted objects). Each login chooses per kind whether a notification also comes as a push or an e-mail.
- **Mail** goes through the organization's SMTP server (Verwaltung → Organisation → Mail).
- **Authentik** (self-hosted) holds logins: e-mail, name, password hash, second factors.

## What the operator has to do

- [ ] Datenschutzhinweise (privacy notice) for members, parents and visitors of public pages; link it under
      Verwaltung → Datenschutz (shown on registrations, public galleries, Mein Konto). Template:
      `docs/privacy/datenschutzhinweise-vorlage.md`.
- [ ] Impressum link (public pages are a website: § 5 DDG).
- [ ] Verzeichnis von Verarbeitungstätigkeiten (Art. 30). Template: `docs/privacy/verarbeitungsverzeichnis-vorlage.md`.
- [ ] Kurzfassung in einfacher Sprache für Kinder und Jugendliche (Art. 12). Template: `docs/privacy/datenschutzhinweise-einfach-vorlage.md`.
- [ ] Contracts for processing on behalf (Art. 28) with: the server host (Hetzner), the mail provider (IONOS), wherever
      backups are stored (the Nextcloud of the Backrest repository), Google if the Drive storage is switched on.
- [ ] Consent on the membership form: health data (Art. 9 (2) a) and photos, separately; for children under 16 from the
      parents. Keep the forms.
- [ ] Copy of `DATA_KEY` and the restic password outside the server.
- [ ] Commit people with access to confidentiality (leaders, Kasse, Stammesführung).
- [ ] Data protection officer: required in Germany when at least 20 people regularly process personal data
      automatically (§ 38 BDSG); a scout group usually stays below, but a contact person is still needed (setting
      "Ansprechperson").
- [ ] A data protection impact assessment (Art. 35) is worth considering: health data of children.
- [ ] Data breaches: report to the supervisory authority within 72 hours (Art. 33); the activity log shows who accessed
      what.
- [ ] Retention: set the periods and switch on automatic deletion, or delete due data regularly.
- [ ] Host level (outside this repository): full disk encryption isn't available on the current VPS; a host firewall
      is still open (see the server notes).
