# 05 Photo metadata, capture time, Chronik (gallery overview)

Four steps, each its own commit: **5a** metadata columns + capture time, **5b** metadata UI on
photos, **5c** Chronik overview (filter, sort, calendar/event switch), **5d** gallery page as a Chronik
entry. Videos are **postponed** (see the end of this file and `docs/TODO.md`); don't build them now.

## Where we are

- `gallery_photos` (migration 0009): `path` (2048 px JPEG), `thumbnail_path` (480 px), `width`,
  `height`, `size`, `taken_at`, `caption`, `review`, `faces_status`, `faces_checked`, `created_by`.
- Upload (`src/utils/gallery.ts` `uploadPhoto`): resizes in the browser, reads EXIF
  `DateTimeOriginal` with the hand-written parser `exifDate()` in `src/utils/images.ts` (JPEG only),
  falls back to `file.lastModified`. HEIC/PNG/WebP get no EXIF date. The resized JPEG carries no
  metadata (canvas), which is fine (no GPS leaks).
- Gallery overview `src/pages/galleries/Index.vue`: cards with cover, title, date, count; no
  filter or sort. Gallery page `src/pages/galleries/Gallery.vue`: grid, review, tagging.
- The organization's website shows its history as **"Chronik & Fotos"**
  (https://stamm-silberfuechse.de/chronik?jahr=2022, entry https://stamm-silberfuechse.de/chronik?id=594):
  - an overview with one entry per year (1980 onward);
  - a year page with a timeline header, arrows to the previous and next year, and the year's
    motto in quotes ("Vollgas");
  - a table of the year's actions grouped by month (month name in the first column, only at the
    first entry of a month), the title, below it the date range in small red text, and on the
    right a camera icon linking to the photos (only when there are photos);
  - an entry page with "zurück" (to the year), the title (h2), a calendar icon with the date range,
    and the photos as a wall of thumbnails sorted by capture time, opening in a lightbox.
  The new overview follows that structure, with our components.

## 5a Data: metadata and capture time (migration `0021_photo_metadata.sql`)

```sql
alter table public.gallery_photos
  -- who took it (a member) or a name (someone outside); the uploader stays in created_by
  add column photographer_person_id uuid,
  add column photographer_name text not null default '',
  -- when it was taken and where that time came from
  add column taken_at_source text not null default 'file' check (taken_at_source in ('exif', 'video', 'file', 'manual')),
  add column camera text not null default '',          -- "Apple iPhone 14", from EXIF Make + Model
  add column original_name text not null default '',   -- file name as uploaded (helps photographers find their originals)
  add foreign key (organization_id, photographer_person_id) references public.persons (organization_id, id) on delete set null (photographer_person_id);
update public.gallery_photos set taken_at_source = 'exif' where taken_at is not null;  -- best guess for existing rows

-- which events appear in the Chronik: a default per calendar, overridable per event
alter table public.calendars add column in_chronik boolean not null default true;     -- the calendar's default
alter table public.events add column in_chronik boolean;                              -- null = follow the calendar, true/false = override
-- events without a calendar follow `true`. Weekly meetings: switch their calendar off.
create function app.event_in_chronik(e public.events) returns boolean language sql stable as $$
  select coalesce(e.in_chronik, (select c.in_chronik from public.calendars c where c.id = e.calendar_id), true) $$;
grant execute on function app.event_in_chronik(public.events) to authenticated;

-- the organization's years: a motto per year for the Chronik ("Vollgas")
create table public.chronik_mottos (
  organization_id uuid not null references public.organizations on delete cascade,
  year integer not null check (year between 1900 and 2200),
  motto text not null default '',
  primary key (organization_id, year)
);
alter table public.chronik_mottos enable row level security;
create policy read on public.chronik_mottos for select to authenticated using (app.is_member(organization_id));
create policy write on public.chronik_mottos for all to authenticated
  using (app.can(organization_id, 'galleries.write')) with check (app.can(organization_id, 'galleries.write'));
```

Who may change metadata: the existing `edit` policy of `gallery_photos` (galleries.write or the
uploader). The guard trigger `app.guard_photo_review` stays as it is (it only protects review and
faces_checked). The change history of plan 04 logs every change of these columns.

Bulk time shift (camera clock was wrong): an RPC so it's one statement and one audit entry per photo:

```sql
create function public.shift_photo_times(photos uuid[], minutes integer) returns integer
language sql security invoker set search_path = '' as $$
  with done as (
    update public.gallery_photos set taken_at = taken_at + make_interval(mins => minutes), taken_at_source = 'manual'
    where id = any (photos) and taken_at is not null returning 1)
  select count(*)::integer from done $$;
grant execute on function public.shift_photo_times(uuid[], integer) to authenticated;
```

(`security invoker`: RLS decides which of the photos may be changed.)

### Capture time on upload

Replace the hand-written parser by the library **exifr** (MIT, reads JPEG, HEIC, TIFF, PNG,
WebP; tree-shakable "lite" build). Pick a version released at least two weeks ago
(`npm view exifr time`), add with `yarn add exifr@<x.y.z>` in the node container.

`src/utils/images.ts`:

```ts
import { parse } from 'exifr'

export interface PhotoMeta { takenAt: Date | null, source: 'exif' | 'file', camera: string }

/** capture time and camera; the time as the camera saw it, with its UTC offset when the camera wrote one */
export async function photoMeta (file: File): Promise<PhotoMeta> {
  try {
    const tags = await parse(file, { pick: ['DateTimeOriginal', 'CreateDate', 'OffsetTimeOriginal', 'Make', 'Model'] })
    const date: Date | undefined = tags?.DateTimeOriginal ?? tags?.CreateDate
    if (date) {
      return { takenAt: withOffset(date, tags?.OffsetTimeOriginal), source: 'exif', camera: cameraName(tags?.Make, tags?.Model) }
    }
  } catch { /* no or broken metadata */ }
  return { takenAt: new Date(file.lastModified), source: 'file', camera: '' }
}
```

- exifr returns `DateTimeOriginal` as a `Date` in the browser's local time zone (EXIF has none).
  When `OffsetTimeOriginal` ("+02:00") exists, compute the exact instant: take the wall clock
  fields (y, m, d, h, min, s) and build `Date.UTC(...) - offsetMinutes * 60000`. Write
  `withOffset()` and `cameraName()` (Make + Model without the make repeated: "Apple iPhone 14",
  not "Apple Apple iPhone 14") as small pure functions with Vitest tests.
- Keep `exifDate()` only if something else uses it; otherwise delete it and its test, and move
  the EXIF test fixtures to `photoMeta` tests (exifr can parse an `ArrayBuffer`; build the tiny JPEG
  like `images.test.ts` does).
- `uploadPhoto(gallery, file, extra)` gets `extra: { photographerPersonId?: string | null,
  photographerName?: string }` and writes `taken_at`, `taken_at_source`, `camera`,
  `original_name: file.name`, and the photographer.
- HEIC: Chrome can't decode HEIC for resizing. Detect `file.type === 'image/heic' || /\.heic$/i`
  and, if `createImageBitmap` fails, show a clear error for that file ("HEIC-Fotos kann dieser
  Browser nicht verkleinern – bitte als JPEG exportieren oder Safari nutzen"); the metadata is
  still read by exifr. (Safari decodes HEIC, so iPhone uploads from Safari work.)

### Upload dialog asks who took the photos

`src/components/gallery/PhotoUploadButton.vue` currently uploads immediately after picking files.
Change: after picking, open a small `FormDialog` "Fotos hochladen":
- "Wer hat die Fotos gemacht?": `v-autocomplete` over members (`taggable_persons` RPC if the user
  may tag, else the persons readable to them), default = the uploader's own person
  (`session.selfPerson`), plus a switch "Jemand außerhalb" that swaps it for a text field (name).
- A summary: "12 Fotos, aufgenommen 28.01.2022 21:06 – 30.01.2022 11:02" (from `photoMeta`,
  read before uploading) and a warning if some have no capture date ("3 ohne Aufnahmezeit: es
  wird das Dateidatum genommen").
- "Hochladen" starts the existing queue (`runQueue`, 3 in parallel) with the progress bar.

## 5b Metadata UI on a photo

`src/components/gallery/PhotoInfo.vue` – a side sheet / dialog opened from the lightbox bar
(icon `mdi-information-outline`, "Details"), for everyone who can see the gallery:

| Row | Content |
|---|---|
| Aufgenommen | `dd.MM.yyyy, HH:mm` + small text "laut Kamera" / "Dateidatum" / "von Hand" (`taken_at_source`) |
| Fotograf:in | person name (link to member if readable) or the free name, or "–" |
| Kamera | `camera` |
| Hochgeladen | uploader name (`created_by` → accounts name via a small RPC `account_names(uuid[])` returning id, name for accounts the caller shares an organization with) + date |
| Personen | names (taggers/reviewers/family only, from `photo_faces`) |
| Öffentlich | the `publicState` summary (taggers/reviewers only) |
| Datei | `original_name`, size (`formatSize`), `width × height` |

Editing (for `galleries.write` or the uploader): a "Bearbeiten" button opens a `FormDialog` with
caption, photographer (member or free name), capture date + time (`v-date-input` + time field),
saving `taken_at_source = 'manual'` when the time changed. Plus the "Änderungen" button of plan 04.

Gallery page bulk actions (selection mode, for `galleries.write` and the uploader on their own
photos):
- "Fotograf:in" – set the photographer for all selected.
- "Zeit verschieben" – dialog with +/- hours and minutes, preview "aus 21:06 wird 22:06", then
  `rpc('shift_photo_times', { photos, minutes })`. Useful when a camera ran an hour off.

Display: the lightbox caption line shows `Foto: <name>` when a photographer is set (right-aligned,
small); the public gallery API (`deploy/api/src/routes/public.js`) returns `photographer`
(person's first name + last initial, or the free name) and the public page shows it the same way.

## 5c Chronik: the overview (`src/pages/galleries/Index.vue` rewritten; nav label "Chronik & Fotos")

Route stays `/fotos` (name `galleries`); add `?jahr=2022` as the selected year (default: the
newest year that has entries). Rename the navigation entry and the home tile to **"Chronik"**
(icon `mdi-book-open-page-variant-outline`), keep "Fotos" in the description.

**What's listed:** past events (`starts_at < now`) whose Chronik switch is on: the event's own
`in_chronik` if set, else its calendar's `in_chronik` default, else on (`app.event_in_chronik()`).
Weekly meetings are kept out by switching their calendar off; an exceptional meeting with great photos
can be switched on for just that event. Load with one RPC to keep it fast:

```sql
create function public.chronik(org uuid, year integer)
returns table (event_id uuid, title text, starts_at timestamptz, ends_at timestamptz, all_day boolean,
               location text, groups uuid[], calendar_id uuid, gallery_id uuid, photo_count integer,
               cover_path text, has_report boolean, published boolean)
language sql stable security invoker set search_path = '' as $$
  with photos as (
    select p.gallery_id, count(*)::integer as n, min(p.thumbnail_path) filter (where p.review = 'approved') as any_thumb
    from public.gallery_photos p
    where p.organization_id = org and p.review <> 'blocked'
    group by p.gallery_id
  )
  select e.id, e.title, e.starts_at, e.ends_at, e.all_day, e.location,
         array(select eg.group_id from public.event_groups eg where eg.event_id = e.id), e.calendar_id,
         g.id, coalesce(ph.n, 0),
         coalesce(e.cover_thumb_path,
                  (select c.thumbnail_path from public.gallery_photos c where c.id = g.cover_photo_id),
                  ph.any_thumb),
         e.report_html <> '', coalesce(g.published, false)
  from public.events e
  left join public.galleries g on g.event_id = e.id
  left join photos ph on ph.gallery_id = g.id
  where e.organization_id = org
    and e.starts_at < now()
    and extract(year from e.starts_at at time zone 'Europe/Berlin') = year
    and app.event_in_chronik(e)
  order by e.starts_at $$;
grant execute on function public.chronik(uuid, integer) to authenticated;

create function public.chronik_years(org uuid)
returns table (year integer, entries integer, motto text)
language sql stable security invoker set search_path = '' as $$
  select y.year, y.entries, coalesce(c.motto, '')
  from (select extract(year from e.starts_at at time zone 'Europe/Berlin')::integer as year, count(*)::integer as entries
        from public.events e
        left join public.galleries g on g.event_id = e.id
        where e.organization_id = org and e.starts_at < now()
          and app.event_in_chronik(e)
        group by 1) y
  left join public.chronik_mottos c on c.organization_id = org and c.year = y.year
  order by y.year desc $$;
grant execute on function public.chronik_years(uuid) to authenticated;
```

Depends on `events.report_html` (plan 06) and `events.cover_thumb_path` (plan 08) – that's why 06
and 08 come first. `security invoker`: members of other organizations get nothing (RLS).

- `photo_count`: photos with `review <> 'blocked'` (reviewers see all; others the same, the
  blocked ones are hidden for them anyway in the gallery page).
- `cover_path`: the event's cover thumbnail (plan 08) or the gallery's cover photo thumbnail, or
  the first photo's thumbnail.
- `has_report`: `report_html <> ''` (plan 06; before 06 exists return false).
- `public.chronik_years(org)` (above) feeds the year picker.

**Where the switch is set (part of 5c):**
- **Calendar** (`pages/admin/Organization.vue`, tab Kalender, calendar dialog): a switch
  "Termine kommen in die Chronik" (hint: "Der Standard für alle Termine dieses Kalenders; einzelne Termine
  können davon abweichen."), saved as `calendars.in_chronik`. The calendar list subtitle shows
  "In der Chronik" when on (next to "Anmeldungen möglich"). Add `in_chronik` to the calendar select in
  `stores/organization.ts` (`Calendar` type) and, when creating a calendar, default **on**. Existing
  calendars get `true` from the migration; afterwards the admin switches the weekly ones off (tell the
  user to do this for the "Gruppenstunden" calendars; check the real names in the app).
- **Event** (`EventEditDialog.vue`, near "Kalender"): a three-way `v-select` "In der Chronik" with
  "Wie der Kalender (ja/nein)" (null; show the calendar's current default in the label), "Ja", "Nein".
  Saves `events.in_chronik`. Not shown for series creation (series events follow their calendar).
- The audit log labels (plan 04) get `in_chronik` → "In der Chronik".

**Layout (desktop and phone):**
1. `PageTitle` "Chronik & Fotos".
2. **Year header** (card): left arrow (previous year with entries), the year big
   (`text-display-small font-Quicksand`), right arrow; below it the motto in quotes
   (`text-title-medium text-medium-emphasis`), and for `galleries.write` a pencil to edit the motto
   (small `FormDialog`, upsert `chronik_mottos`). A `v-select`/menu "Jahr" listing all years with
   their counts for jumping far (on the website: the year grid "Jahr 1980 … ").
3. **Filter bar:** search field (title/location, client-side), group chips (the organization's
   groups that appear in this year's entries; an entry matches if any of its groups is selected
   or a descendant of it, use `withDescendants`), toggles "Nur mit Fotos", "Mit Bericht", and a
   sort toggle "Ältestes zuerst / Neuestes zuerst" (default: oldest first, like the website).
   View toggle "Liste / Kacheln" (`localStorage` key `sms-chronik-view`).
4. **List view** (default, like the website): entries grouped by month; month name as
   `v-list-subheader` (only once per month). Each entry: a 64×48 cover thumbnail (rounded, or a
   neutral placeholder icon), the title (`text-title-small`), the date range (`formatRange`, small,
   `text-primary`), location; on the right icons with counts: `mdi-camera` + photo count (when > 0),
   `mdi-text-box-outline` when there's a report, `mdi-earth` when the gallery is published (only for
   reviewers). The whole row links to the entry (5d).
5. **Tile view:** the current cards (cover 180 px, title, date, count, chips), sorted and filtered
   the same way.
6. Empty year: "Für <Jahr> ist noch nichts eingetragen."

## 5d The entry: gallery page as a Chronik entry (`src/pages/galleries/Gallery.vue`)

Reorganize the top of the page; the photo management (selection, review, tagging, upload) stays.

- `PageTitle` back target: `{ name: 'galleries', query: { jahr: <year of the event> } }`.
- **Header card:** the event's cover image (plan 08) as a 21:9 banner (max 280 px high) if there
  is one; below it the title (h2 style), a row with `mdi-calendar` + date range, `mdi-map-marker`
  + location (link to the event), group chips, and the photographers ("Fotos: Anna B., Tim K.",
  distinct photographers of the photos).
- **Fahrtenbericht** (plan 06) right below, if present: rendered HTML (sanitized), author line.
- **Photo wall:** a justified layout instead of the square grid for viewers (like the website's
  `sf-gallery`): rows of photos with their natural aspect ratio (from `width`/`height`), row
  height ~220 px desktop / ~140 px phone, the last row not stretched. New component
  `components/gallery/PhotoWall.vue` (props like `PhotoGrid`: photos, urls, badges, selecting,
  selection; emits open). Algorithm: walk the photos, accumulate `aspect = w/h` until
  `sum(aspect) * targetHeight >= containerWidth`, then scale the row to fit exactly; recompute on
  resize (`ResizeObserver`), zoom (`useTileSize` sets the target height instead of the tile width).
  Keep `PhotoGrid` (square) as the option for selection mode and on small screens if the wall gets
  too fiddly: a toggle "Raster / Wand" next to `TileZoom`.
- **Sorted by capture time** ascending (as now), with day separators when the gallery spans
  several days ("Freitag, 28. Januar") – the wall breaks rows at day boundaries.
- **Previous / next entry** of the same year at the bottom (two text buttons with titles), using the
  `chronik()` RPC result order.

## Later (not now): videos

Postponed by the user. The design notes are kept in `docs/TODO.md` ("Videos in galleries") so they
aren't lost. Do not add video columns, uploads or players in this work; the metadata design above
(capture time, camera, photographer, original name) already fits a later `kind` column.

## Tests

- pgTAP `chronik.test.sql`: `chronik()` lists past events by the switch: calendar default on → listed,
  calendar off → not listed, event override true/false wins over the calendar, no calendar → listed;
  future events never; members of another organization get nothing;
  `shift_photo_times` moves only photos the caller may edit; `chronik_mottos` write needs
  `galleries.write`.
- Vitest: `withOffset`, `cameraName`, the PhotoWall row-breaking function (extract it as a pure
  `layoutRows(aspects, width, targetHeight, gap)` in `src/utils/photoWall.ts`), `videoCreationTime`.
- e2e `12-chronik.mjs`:
  - upload 3 photos with EXIF dates and choose a photographer in the dialog; the info sheet shows
    "laut Kamera" and the name; shift the time of one by +1 h and see the order change;
  - an event in a calendar with the switch off is missing from the Chronik until its own switch is set to "Ja";
  - the Chronik year page shows the event under its month with camera count; year arrows work;
    the motto can be edited by the stafue; filters "Nur mit Fotos" and a group chip narrow the list;
    sorting flips the order; the tile view shows the same entries;
  - the entry page shows the header, the wall (rows fit the width: no horizontal scroll at 390 and
    1400 px), previous/next.
  Reuse the photo generation of spec 05; to write EXIF into a generated JPEG, reuse its
  `withExifDate` helper (add `OffsetTimeOriginal` if testing offsets).

## Acceptance

- Calendars and events control whether they appear in the Chronik (calendar default, event override).
- New uploads store capture time (EXIF incl. offset, else file date), camera, original file name,
  photographer; existing photos keep working.
- Photographer and time are editable (single and bulk); the change history shows these edits.
- The overview reads like the website's Chronik (years, motto, months, camera icons) and can be
  filtered and sorted; the entry page has header, report, wall, prev/next.
