# 04 Change history: who changed which field, when, from what to what

## Goal

For members, events and photos (and galleries), every change is recorded field by field: who,
when, old value, new value. It is shown in a dialog ("Änderungen") opened from the item.
Recording happens in the database (triggers), so it covers every way of changing data (app,
imports, provisioning, sms-api).

Not the same as the existing `person_history` (milestones like "joined group X", shown in
"Verlauf"); that stays. The new log is the detailed audit trail.

## Data model (migration `0018_audit_log.sql`)

```sql
create table public.audit_log (
  id bigint generated always as identity primary key,
  organization_id uuid not null references public.organizations on delete cascade,
  -- what the entry belongs to (the dialog asks by subject)
  subject_type text not null check (subject_type in ('person', 'household', 'event', 'photo', 'gallery')),
  subject_id uuid not null,
  -- where the change happened (a person's change can come from persons, person_details, emergency_contacts)
  source text not null,          -- table name, e.g. 'persons', 'person_details', 'events'
  row_id text,                   -- the changed row (for details: '<person_id>/<section>')
  section text not null default 'general',   -- general | health | bank (decides who may read it)
  action text not null check (action in ('insert', 'update', 'delete')),
  -- {"<field>": {"old": <json>, "new": <json>}, ...}; for jsonb columns one entry per inner key ("custom.allergien")
  changes jsonb not null,
  at timestamptz not null default now(),
  by uuid default auth.uid()     -- Authentik user (accounts.id); null = system (import, provisioning, triggers)
);
create index audit_log_subject on public.audit_log (subject_type, subject_id, at desc);
create index audit_log_org_at on public.audit_log (organization_id, at desc);
alter table public.audit_log enable row level security;
-- no policies: read only through public.audit_entries() below; written only by the trigger
```

### The trigger

One generic function, configured per table with trigger arguments:

```sql
-- tg_argv[0] = subject_type, tg_argv[1] = name of the column holding the subject id ('id', 'person_id', ...)
-- tg_argv[2] = section: a fixed value ('general') or '@section' to take the row's "section" column
create function app.audit() returns trigger language plpgsql security definer set search_path = '' as $$
declare
  old_row jsonb := case when tg_op <> 'INSERT' then to_jsonb(old) end;
  new_row jsonb := case when tg_op <> 'DELETE' then to_jsonb(new) end;
  r jsonb := coalesce(new_row, old_row);
  diff jsonb := '{}'::jsonb;
  key text;
  inner_key text;
  skip text[] := array['updated_at', 'updated_by', 'created_at', 'created_by', 'faces_status',
                       'reviewed_at', 'reviewed_by', 'faces_checked_at', 'faces_checked_by', 'id', 'organization_id'];
begin
  for key in select jsonb_object_keys(coalesce(new_row, '{}') || coalesce(old_row, '{}')) loop
    continue when key = any (skip);
    -- jsonb objects (persons.custom, person_details.data): one entry per inner key
    if jsonb_typeof(coalesce(new_row -> key, old_row -> key)) = 'object' and key in ('custom', 'data') then
      for inner_key in select jsonb_object_keys(coalesce(new_row -> key, '{}') || coalesce(old_row -> key, '{}')) loop
        if (old_row -> key -> inner_key) is distinct from (new_row -> key -> inner_key) then
          diff := diff || jsonb_build_object(key || '.' || inner_key,
            jsonb_build_object('old', old_row -> key -> inner_key, 'new', new_row -> key -> inner_key));
        end if;
      end loop;
    elsif (old_row -> key) is distinct from (new_row -> key) then
      diff := diff || jsonb_build_object(key, jsonb_build_object('old', old_row -> key, 'new', new_row -> key));
    end if;
  end loop;
  if diff = '{}'::jsonb then
    return null;
  end if;
  insert into public.audit_log (organization_id, subject_type, subject_id, source, row_id, section, action, changes)
  values ((r ->> 'organization_id')::uuid, tg_argv[0], (r ->> tg_argv[1])::uuid, tg_table_name,
          coalesce(r ->> 'id', (r ->> 'person_id') || '/' || (r ->> 'section')),
          case when tg_argv[2] = '@section' then r ->> 'section' else tg_argv[2] end,
          lower(tg_op), diff);
  return null;
end $$;
```

Attach (all `after insert or update or delete … for each row`):

| Table | subject_type | subject column | section |
|---|---|---|---|
| `persons` | person | `id` | general |
| `person_details` | person | `person_id` | `@section` (health/bank) |
| `emergency_contacts` | person | `person_id` | health |
| `household_members` | person | `person_id` | general |
| `group_memberships` | person | `person_id` | general |
| `households` | household | `id` | general |
| `events` | event | `id` | general |
| `event_groups` | event | `event_id` | general |
| `galleries` | gallery | `id` | general |
| `gallery_photos` | photo | `id` | general |
| `photo_faces` | photo | `photo_id` | general |

Notes:
- `persons.photo_path`, `events.attachments`, `gallery_photos.path` are logged like any field
  (shown as "Foto geändert" / "Anhänge geändert" in the UI, see below).
- Inserts log every non-null field as `{old: null, new: …}` – that's "created with …". Deletes log
  every field as `{old: …, new: null}`.
- Volume is small (a few rows per edit); no retention limit.
- **Deleting forgets:** when a person, household, event, photo or gallery is deleted, its log is
  deleted too (privacy; nothing about a deleted person stays). One function
  `app.audit_forget()` (argument: subject type), attached as `after delete … for each row` with the
  trigger name `zz_audit_forget` so it fires **after** the `audit` trigger (Postgres fires triggers
  of the same kind in name order): `delete from public.audit_log where subject_type = tg_argv[0]
  and subject_id = old.id`. Rows of child tables deleted by cascade (e.g. `person_details` of a
  deleted person) log nothing that survives, because their entries carry the person as subject.
- `faces_status` is derived (never edited) → skipped; tagging changes come through `photo_faces`.

### Reading: one RPC that checks access and adds the editor's name

```sql
create function public.audit_entries(subject_type text, subject_id uuid, lim integer default 200)
returns table (id bigint, at timestamptz, by uuid, by_name text, source text, section text, action text, changes jsonb)
language plpgsql stable security definer set search_path = '' as $$
declare
  org uuid;
  subjects uuid[] := array[subject_id];
  sections text[] := array['general'];
begin
  lim := least(greatest(coalesce(lim, 200), 1), 1000);
  case subject_type
    when 'person' then
      select p.organization_id into org from public.persons p where p.id = subject_id;
      if org is null or not app.can_read_person(org, subject_id) then
        return;
      end if;
      if app.can_section(org, subject_id, 'health') then sections := sections || 'health'; end if;
      if app.can_section(org, subject_id, 'bank') then sections := sections || 'bank'; end if;
      -- the person's households belong to their history too
      subjects := subjects || array(select m.household_id from public.household_members m where m.person_id = subject_id);
    when 'event' then
      select e.organization_id into org from public.events e where e.id = subject_id;
      if org is null or not (app.can(org, 'events.write') or app.manages_registrations(org, subject_id)) then
        return;
      end if;
    when 'photo' then
      select p.organization_id into org from public.gallery_photos p where p.id = subject_id;
      if org is null or not (app.can(org, 'galleries.write') or app.can(org, 'faces.read')) then
        return;
      end if;
    when 'gallery' then
      select g.organization_id into org from public.galleries g where g.id = subject_id;
      if org is null or not (app.can(org, 'galleries.write') or app.can(org, 'faces.read')) then
        return;
      end if;
    else
      return;
  end case;

  return query
    select l.id, l.at, l.by, coalesce(nullif(a.name, ''), nullif(a.email, ''), 'System'), l.source, l.section, l.action, l.changes
    from public.audit_log l
    left join public.accounts a on a.id = l.by
    where l.organization_id = org and l.subject_id = any (subjects)
      and (l.subject_type = audit_entries.subject_type or (audit_entries.subject_type = 'person' and l.subject_type = 'household'))
      and l.section = any (sections)
    order by l.at desc, l.id desc
    limit lim;
end $$;
revoke execute on function public.audit_entries(text, uuid, integer) from anon, public;
grant execute on function public.audit_entries(text, uuid, integer) to authenticated;
```

Access rules inside (return no rows when not allowed; never raise, so the UI just shows "keine"):

| Subject | Readable by | Sections |
|---|---|---|
| person | `app.can_read_person(org, person)` for `general`; `app.can_section(org, person, 'health')` for `health`; `… 'bank'` for `bank` | filter rows per section |
| household | `app.can(org, 'persons.read')` or the household is in `app.visible_household_ids()` | |
| event | `app.can(org, 'events.write')` or `app.manages_registrations(org, event)` | |
| photo, gallery | `app.can(org, 'galleries.write')` or `app.can(org, 'faces.read')` | |

`by_name`: `coalesce(nullif(a.name, ''), a.email, 'System')` from `public.accounts a` (left join on
`by`); if `by` is null → `'System'`. The organization of the subject comes from its table (persons,
households, events, gallery_photos, galleries). Order `at desc, id desc`, limit `lim` (max 1000).

For the member dialog also include the person's households: the RPC with `subject_type =
'person'` additionally returns the `household` entries of all households the person belongs to
(`subject_id in (select household_id from household_members where person_id = …)`), with
`source = 'households'`.

Revoke `app.audit()`, `app.audit_forget()` from `anon, authenticated, public` (and add them to
`deploy/db/grants.sql`). Grant `public.audit_entries` to `authenticated`.

## UI: `components/ChangeHistoryDialog.vue`

```ts
props: { subjectType: 'person' | 'event' | 'photo' | 'gallery', subjectId: string, title?: string }
// activator slot like FormDialog; uses FormDialog with readonly (only "Schließen")
```

Content (`FormDialog` with `readonly`, `max-width 760`, title "Änderungen"):
- Loads `rpc('audit_entries', { subject_type, subject_id })` when opened.
- Filter chips at the top (only those present): "Alle", "Allgemein", "Gesundheit", "Bank",
  "Haushalt", "Gruppen", "Fotos" (by `source`/`section`).
- A list grouped by day (`v-list-subheader`, "Dienstag, 20. Oktober 2026"). Each entry:
  - line 1: `HH:mm · <by_name>` and the action ("angelegt" for insert, "gelöscht" for delete,
    nothing for update);
  - then one row per changed field: **label** (left, `text-medium-emphasis`), old value
    (struck through, `text-error`), arrow, new value (`text-success`). Long text (more than
    80 characters or HTML) shows "Text geändert" with an expand button that shows old and new as
    plain text (`plainText()` from `utils/format`).
- Empty: "Noch keine Änderungen aufgezeichnet." (entries start with migration 0018).

### Labels and values: `src/utils/audit.ts` (pure, with Vitest tests)

```ts
export function fieldLabel (source: string, field: string, ctx: LabelContext): string
export function formatValue (source: string, field: string, value: unknown, ctx: LabelContext): string
export interface LabelContext {
  fields: FieldDefinition[]               // organization.fields (custom/health/bank labels)
  groups: Map<string, { name: string }>    // organization.groupById
  calendars: Map<string, { name: string }>
  persons?: Map<string, string>            // id -> name, for photographer/person ids if loaded
  stages?: Map<string, { name: string }>   // award stages
}
```

Label tables (German), e.g. persons: `first_name` Vorname, `last_name` Nachname, `nickname`
Fahrtenname, `birthday` Geburtstag, `email` E-Mail, `phone` Telefon, `mobile` Mobil, `status`
Status, `member_no` Mitgliedsnummer, `member_since` Mitglied seit, `member_until` Mitglied bis,
`photo_consent` Fotoerlaubnis, `photo_path` Profilbild, `account_id` Login, `custom.<key>` → label
of the field definition (section general), `data.<key>` (person_details) → label from the health/
bank field definitions; household_members: `household_id` Haushalt (value: household name if
known, else "ein Haushalt"), `role` Rolle (Kind/Erwachsen/Erziehungsberechtigt); group_memberships:
`group_id` Gruppe (name), `function` Funktion (Leitung/Mitglied); households: `name` Bezeichnung,
`street` Straße, `zip` PLZ, `city` Ort, `lat`/`lon` hidden (skip in the UI: coordinates follow the
address); events: `title` Titel, `starts_at` Beginn, `ends_at` Ende, `all_day` Ganztägig,
`location` Ort, `location_lat/lon` hidden, `calendar_id` Kalender (name), `description`
Beschreibung, `registration*` Anmeldung … (labels from `EventEditDialog`), `report_html`
Fahrtenbericht, `cover_path` Titelbild, `feed_enabled` Live-Feed; event_groups `group_id` Gruppe;
gallery_photos: `caption` Bildunterschrift, `taken_at` Aufgenommen, `review` Prüfung
(Ungeprüft/Freigegeben/Gesperrt), `photographer_person_id`/`photographer_name` Fotograf:in,
`faces_checked` Personen fertig markiert; photo_faces: `person_id` Person (name), `identity`
(Person/Unbekannt/Nicht erkennbar), `box` "Rahmen", `confirmed` Bestätigt; galleries: `title`,
`published` Veröffentlicht, `cover_photo_id` Titelbild.

Values: booleans "ja"/"nein"; dates `dd.MM.yyyy`, timestamps `dd.MM.yyyy HH:mm`; null/"" "–";
enums through the label maps above; ids through the context maps, else "–"; objects/arrays
(attachments, box, registration_fields) "geändert". Fields not in the tables: show the raw key
and a short JSON (never crash on unknown keys).

### Where the dialog opens

- **Member page:** in the header card, an icon button `mdi-history` with tooltip "Änderungen",
  visible when `session.can('persons.read') || session.canActFor(id) || leads` (the RPC filters
  sections). Optional extra: each section card (Allgemein, Gesundheit, Bankverbindung) gets the
  same icon in its header that opens the dialog pre-filtered to that section.
- **Event page:** in the `PageTitle` actions, an icon button `mdi-history` "Änderungen" for
  `events.write` and registration managers.
- **Photo (lightbox, gallery page):** for `galleries.write` / `faces.read` an icon button in the
  lightbox bar opening the dialog for the current photo; and on the gallery page header for the
  gallery itself.

## Tests

- **pgTAP `deploy/db/tests/audit.test.sql`:**
  - updating a person's email logs one entry with old/new and `by`;
  - a custom field change logs `custom.<key>`;
  - a health detail change logs section `health`;
  - a leader sees general and health entries of their member, not bank; a treasurer (`bank.read`)
    sees bank but not health; an unrelated member gets no rows;
  - unchanged updates log nothing;
  - deleting the person removes their log;
  - event and photo changes, readable only by `events.write` / `galleries.write`.
- **Vitest `src/utils/audit.test.ts`:** labels for base, custom and detail fields; values for
  booleans, dates, enums, unknown keys.
- **e2e `11-change-history.mjs`:** the stafue edits a member's mobile number, opens
  "Änderungen" on the member page and sees "Mobil" with old → new and their own name; the parent
  (acts for the child `person-h1-c1`) opens the dialog for the child and sees the same entry; the
  Führungsrunde account (no `bank.read`) doesn't see a bank change made by the stafue (filter chip
  "Bank" absent); an event title change shows in the event's dialog for the stafue.

## Acceptance

- Every change to the listed tables appears in the dialog with field label, old → new, who, when.
- Sections are only visible to those who may read them; editors without a visible account show
  as their account name (the RPC is security definer) or "System".
