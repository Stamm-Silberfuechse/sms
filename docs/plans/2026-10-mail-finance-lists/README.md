# Mail, finances, lists (2026-10-21)

Requests after the admin round, done in one go (migration 0034, spec 22). Status: done.

| Request | What was built |
|---|---|
| Mail settings (SMTP password, port, ...) | tab "Mail" in Organisation: senders + own SMTP server (`mail_settings`, password AES-GCM encrypted by sms-api with `SETTINGS_KEY`, write-only), test mode, reply-to, "Verbindung prüfen", "Testmail an mich"; per-organization mailer with the `.env` settings as fallback |
| Sent mails as text, rendered mail, keep the recipients card | sent/approved mails show a facts table (sender, subject, to, groups, parents yes/no, further recipients, template, attachments with download, written/approved/sent by and when) and the rendered mail; the recipients card stays |
| Kassenwart section, yearly fees, months, SEPA via sepa-tool | nav entry "Finanzen" (`fees.read/write`): Beiträge (year amount, months per member, whole year with one click, months from joining/leaving, own amount, sums), Lastschriften (runs, download, take back), Einstellungen (creditor); XML built by `deploy/api/sepa/sepa_build.py`, adapted from sepa-tool (python-sepaxml, schema-validated) |
| Arbitrary member lists, saved, filters, exports, templates per role | `member_lists`: any columns/order, filters, sorting, source (all, groups, event participants), shared lists, templates (`lists.templates`), presets (Kontakt, Notfall und Gesundheit, Geburtstage, Adressen), PDF/Excel/CSV; "Teilnehmerliste" on event pages |
| Merge Mitglieder and Gruppen | one nav entry, tabs Mitglieder / Gruppen / Listen |
| Verlauf: edits only in the history dialog, table for all entries | status/login/household-role edits left out of the card; button top right and "Alles anzeigen" open a table (date, kind, entry) with search and kind filter |
| Drawer density, "Übersicht" only highlighted on itself | `density="compact"`, `exact` on the overview |

## Notes

- Roles: Kassenwart `fees.write`, `lists.write`; Stammesführung `fees.read`, `lists.write`, `lists.templates`; Führungsrunde
  `lists.write`; leaders without a role may use lists anyway; Administration has `all`.
- The fee year 2026 in the dev database was created by the webmaster while trying the page (left as is); tests use 2099.
- Bank field keys are fixed (account_holder, iban, bic, mandate_ref, mandate_date), as in the configuration.
