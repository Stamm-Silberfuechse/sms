# Browser tests

End-to-end tests with Playwright against a running installation (the one in `deploy/.env`),
signing in through the real Authentik. **Only against the development installation** (`stage: development` in
`sms.config.yaml`, `dev.sms.*`; the beta has real users, `accounts.py` refuses to run there). `run.sh` creates throwaway accounts
(`sms-e2e-*@example.invalid`), runs the specs and deletes the accounts and everything the tests
created (events, mails, lost items, photos, files, invitations) afterwards.

```
AUTHENTIK_ADMIN_TOKEN=... e2e/run.sh                 # all specs
AUTHENTIK_ADMIN_TOKEN=... e2e/run.sh 05-media        # one spec
AUTHENTIK_ADMIN_TOKEN=... e2e/run.sh review          # screenshots of every page and dialog
```

| Spec | Covers |
|---|---|
| `01-members` | parent view (family, child data, edit limits), member list, search and filters, groups, logout, phone layout |
| `02-calendar-fundsachen` | events with attachments, month view, lost items with photos, read-only for parents |
| `03-mails` | newsletter: write, recipient preview, submit, approve and send (test mode), sent mail as facts + rendered mail, double send refused |
| `04-admin` | invitation through Authentik, first sign-in links the person, roles as Authentik groups |
| `05-media` | recurring events, gallery upload/review/publish, public page, avatar, photo consent |
| `06-households-organization` | households (assign, add, roles, leave), organization settings (group kinds, fields, title) |
| `07-registrations` | event registration: per calendar, public link without login (siblings, waiting list), signed-in parent picks a child, allergies only with the health consent and stored encrypted, organizer list (decrypted), paid, take over as member (allergies become encrypted health data) |
| `08-history-places-templates` | event location and household address from OpenStreetMap with map, past event with participants and attendance, child moves out (history, address, emergency contact), MJML templates (editor, errors, default, used by mails), photo zoom, compact title on phones |
| `09-awards-permissions` | versions in the settings, role matrix (read/write), Halstuch on the member page and at an event, attendance of a group meeting (not visible to the family), a parent's family history on a phone |
| `10-photo-tags` | tagging page (box + person, nobody recognizable, search), derived publishing and consent changes, the member's photo page (chip, groups, lightbox, consent by the parent), who sees tags and installation info |
| `11-change-history` | change history dialog on member and event (who, when, old → new), bank/health sections only for those who may read them (as "changed", never the value; the IBAN only encrypted in the database), the family sees the child's history |
| `12-event-cover` | cover of an event: upload in the dialog, thumbnails in the calendar list, public registration page only after approval and tagging, choose from the gallery, remove |
| `13-event-report` | Fahrtenbericht: no empty card, "Fahrtenbericht schreiben" on a past event, author, public gallery page (sanitized, only when marked public), parents read but cannot write |
| `14-chronik` | Chronik: year page (listed events, per-event switch, motto, filters, sorting, tiles), upload with EXIF time and photographer, photo details, bulk time shift, entry page (wall, previous/next), phone |
| `15-feed` | live feed: switched on in the event dialog, post with photos and link, family reads/likes/is subscribed, pin and edit, everyone else sees nothing |
| `16-edit-prefill` | edit dialogs (event, all-day event, group, member section) show every stored value; discarded input does not come back |
| `17-attendance-series` | Gruppenstunden: table over a series (tick/untick, phone), attendance card on the day itself, the count on the member page for leaders only (the family sees none) |
| `18-media` | media overview: tree with named folders, files with upload time/copies/usage, phone, only with `media.read` |
| `19-logins` | logins in the app: approve a pending registration, block/unblock a login (old token sees nothing at once) with its log, sign out, refusals (administrators, oneself, non-admins) |
| `20-account` | Mein Konto: the page, notification choices per login (feed/push/newsletter), links to Authentik's flows, sign out everywhere |
| `21-admin-round` | file overview loads, color palette (light/dark value, used by color fields, theme variables in both modes), Felder tab layout, Halstücher only at events switched on in the dialog, report before photos (event page and Chronik entry), activity log (admin only, search, details, phone), logins table (search, columns, expand) |
| `22-mail-finance-lists` | navigation (one entry for members/groups/lists, overview only on itself, compact drawer), Verlauf card without edits and its table dialog, mail server settings (password never returned, failed test reported), Kassenwart: creditor data, fee year, whole year with one click, 9 months = 30 €, SEPA XML (pain.008) download, take back; lists as column configurations: example, columns, save, PDF/Excel/CSV, shared, shown as "Ansicht" of the member table, phone, parents locked out |
| `23-privacy` | Verwaltung → Datenschutz (encryption active, nothing in clear text, links and contact stored), health data only as ciphertext in the database and clear text refused, clear on the member page, Datenauskunft and "Meine Daten herunterladen" decrypted, reads logged without values, change history without values, map tiles from the own server, HSTS and security headers |
| `24-ui-round` | UI round of 2026-10-22: one page width (1400 px) on all pages; one "Dateien" page with two tabs; a login linked to a household manages its children (Mein Konto); "Dev"/"Beta" badge next to the title; registration prefills the invited family members; avatar menu / "Anmelden" on the public registration page; tables on a phone; logins without a member highlighted, push address opens the registrations; member search by first name (#30), roles card on Mein Konto (#41), Organisation tab order (#37), group leader chip (#48), page for a login without a member (#28), links on the start page per group (#26), events only for their groups (#27) |
| `26-ui-consistency` | one look for the same control (#35): all search fields have the same height, a placeholder, width 320 px (grids excepted), fit on a phone |
| `25-search` | search and navigation dialog (#36): Ctrl+K and `/`, first name search, Enter opens, `g m`, `?`, a parent finds only the own family and no admin pages, fullscreen on a phone |
| `review` | viewport screenshots of all pages and dialogs, desktop and phone, overflow check |

Requirements: Docker, the placeholder data (`deploy/IMPORT.md`), and while the app is restricted
to `authentik Admins`, the test accounts join "SMS Testzugang" (app access without admin rights). Results: `e2e/out/shots`, `e2e/out/review`.
