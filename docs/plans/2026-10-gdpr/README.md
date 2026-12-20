# Data protection (DSGVO) round (2026-10-21)

Request: "This entire project needs to comply with German GDPR. Especially banking details as well as health details
must be encrypted in a safe way." Migration 0035, spec 23. Status: done (all 23 browser specs pass together; dev data encrypted with `sms-admin.py seal`).
Open items for the organization and later work: [`follow-up.md`](follow-up.md).

Software alone can't make an organization compliant (records of processing, contracts with processors and the privacy
notice are the operator's job); this round makes the platform do its part and documents the rest in `docs/privacy.md`.

## 1. Encryption of health and bank data (Art. 9, Art. 32)

- Encrypted in sms-api, never in the database: AES-256-GCM per value, key `DATA_KEY` in `deploy/.env` (only sms-api
  gets it). Stored as `enc:v1:<key id>:<base64 iv|tag|ciphertext>`; the additional data binds a value to its
  organization, section and field (`<org>|health|allergies`), so a value can't be moved to another field or organization.
- What is encrypted: every value of `person_details.data` (health and bank sections), `event_registrations.diet` and
  `.allergies`, the XML of `sepa_runs` (IBANs, names).
- The database refuses clear text there (check constraints `app.is_sealed`), so no path can store it by mistake.
- Reading: `POST /api/sensitive/persons` and `POST /api/sensitive/registrations`. sms-api reads the rows as the user
  (row-level security decides) and decrypts. There is no "decrypt this value" endpoint, so stolen ciphertext (backup,
  dump) can't be decrypted through the app.
- Writing: `PUT /api/sensitive/persons/:id/:section` (only configured fields; unchanged values keep their ciphertext, so
  the history shows only real changes).
- Existing data: `sms-admin.py seal` encrypts what is still clear text, validates the constraints and rewrites the tables
  (`VACUUM FULL`) so no old clear-text row versions stay on disk. The same command re-encrypts everything under an older key
  after a key change (`DATA_KEY` new, the old one in `DATA_KEY_OLD` until done).
- Import: `sms-admin.py import` encrypts health and bank values through the sms-api container before loading.

## 2. Logs without sensitive values (Art. 5 (1) c)

- Change history (`audit_log`) and activity log (`activity_log`) record only *that* a health/bank field (or diet,
  allergies) changed, never the value. The migration removes values already logged.
- Deleting a person removes the changed values from the activity log entries about them (who did what when stays for
  the year the log is kept).
- Reading health or bank data (member page, lists, registrations, SEPA) and exporting lists with such columns is
  logged (accountability, Art. 5 (2)).

## 3. Rights of the people concerned (Art. 15, 20)

- "Meine Daten herunterladen" on Mein Konto: everything stored about the login and the persons it acts for, as JSON.
- "Datenauskunft" on a member page (persons.write): the same for that person.

## 4. Storage limitation (Art. 5 (1) e)

- Settings under Verwaltung → Datenschutz: months after which health data of former members, bank data of former
  members (14 months after the last debit is the SEPA minimum) and diet/allergies of past event registrations are deleted.
- The page lists what is due and deletes it on request; optional automatic deletion (daily by sms-api).

## 5. Transparency and consent (Art. 7, 9 (2) a, 13)

- Organization settings: link to the privacy notice and the imprint, contact for data protection. Shown on public
  pages (registration, gallery), in the app menu and on the Datenschutz page.
- Public registration: link to the privacy notice; diet/allergies only stored with an explicit consent checkbox
  (recorded with the time in the submission).

## 6. Third parties and transport

- Map tiles through sms-api (`/api/public/tiles/...`, cached), so no visitor's IP address goes to OpenStreetMap.
- Caddy: HSTS and security headers for the app.

## 7. Documentation

- `docs/privacy.md`: what the platform does, keys and their backup, rotation, retention, logs, processors, operator
  checklist. Templates in German: record of processing, privacy notice.
