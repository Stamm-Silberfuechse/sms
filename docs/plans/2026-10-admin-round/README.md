# Admin round (2026-10-21)

Eight requests after the accounts/media round, done in one go (migration 0033, spec 21). Status: done.

| # | Request | What was built |
|---|---|---|
| 1 | Halstücher only at some events, switchable in the edit dialog (future and past) | `events.awards_enabled` (backfilled for events that already have awards), switch in `EventEditDialog` for all scopes; the Halstücher card and the event choice of `AwardDialog` follow it; "Halstuchverleihung" in the event details |
| 2 | Verwaltung → Dateien always showed an error | `storage_overview()` nested aggregates (`jsonb_agg(count(*))`) and failed as soon as there were files; rewritten with a subquery |
| 3 | Extensive logging, a page for admins | `activity_log` + trigger `app.log_activity()` on all organization tables (who, how, old/new values, label, links), `app.log_event()` for sms-api actions (roles, login link/invite/unlink, mail sending, cleanup, thumbnails), sign-ins (`log_sign_in`), `login_log` included; page Verwaltung → Protokoll (`log.read`, server-side filters/search/paging, expandable rows); kept a year |
| 4 | Felder tab: headings stuck to the left edge | per section a header row (icon, title, hint, "+ Feld"), indented list with type icons and chips, dividers |
| 5 | Color management (any number of colors, light and dark mode) | `organization_colors` (light + optional dark value), tab "Farben", theme colors `pal-<key>` in both themes, `ColorField` everywhere (roles, kinds, groups, Halstücher, calendars), config `colors:`, seeded from the colors used so far |
| 6 | Better user management like the BBV app's table | Zugänge as `v-data-table`: search, role and status filters, column menu (remembered), sortable columns incl. last sign-in and registration date, expandable rows, dimmed blocked/deactivated logins |
| 7 | Attendance counts only for Gruppenführung, Stammesführung, Admin (in the rules) | RLS of `event_attendance`: leaders of the person's or event's groups, `attendance.read` (Stammesführung, Führungsrunde; Administration has `all`); the family's cards and history entries are gone |
| 8 | Chronik event: photos after the Fahrtenbericht, no empty report card, leaders can add/edit | `EventReport` renders nothing without a report and exposes `open()`; "Fahrtenbericht schreiben" in the event title and on the Chronik entry; photos right after the report on the event page; the Chronik entry uses the same component (edit there too) |

## Deviations and notes

- Who reads attendance: `attendance.read` (Stammesführung and Führungsrunde, i.e. the Gruppenführung circle; Administration
  has `all`) and the leaders of the person's or the event's groups. `registrations.read/write` alone (Kassenwart) no longer
  reads or ticks it.
- Registrations of trips (`event_registrations.attended`) stay visible to families: that is their own registration, not the
  Gruppenstunden count.
- "Sign out everywhere" from Mein Konto is not in the activity log (that route has no organization).
- The e2e accounts got an administrator (`admin`, "Anton Administration") for the log; the cleanup sets
  `app.skip_activity = 'on'` and removes log entries about test data.
