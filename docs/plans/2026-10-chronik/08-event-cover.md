# 08 Cover images for events

## Goal

An event can have a cover image: uploaded directly, or chosen from the event's gallery. It shows
as a banner on the event page, as a thumbnail in the calendar list, on the home page, in the
Chronik (plan 05) and on the public registration page.

**Consent matters**, because the registration page is public: a cover that shows people may only
appear on public pages when everyone recognizable on it has photo consent. To get that for free,
an uploaded cover is stored **as a photo of the event's gallery** (marked as cover), so tagging
(plan from migration 0017) and the automatic decision apply to it.

## Data (migration `0019_event_cover.sql`)

```sql
alter table public.events
  add column cover_photo_id uuid,          -- a gallery photo of this event
  add column cover_path text,              -- copies of the photo's paths, so lists need no join
  add column cover_thumb_path text,
  add column cover_focus_y real not null default 0.5 check (cover_focus_y between 0 and 1),  -- vertical focus for banners
  add foreign key (organization_id, cover_photo_id) references public.gallery_photos (organization_id, id) on delete set null (cover_photo_id);

-- keep the copied paths in step with the photo (and clear them when it's deleted)
create function app.sync_event_cover() returns trigger language plpgsql as $$
begin
  if new.cover_photo_id is distinct from old.cover_photo_id or tg_op = 'INSERT' then
    select p.path, p.thumbnail_path into new.cover_path, new.cover_thumb_path
    from public.gallery_photos p where p.id = new.cover_photo_id;
    if new.cover_photo_id is null then
      new.cover_path := null;
      new.cover_thumb_path := null;
    end if;
  end if;
  return new;
end $$;
create trigger sync_cover before insert or update of cover_photo_id on public.events
  for each row execute function app.sync_event_cover();
-- the FK sets cover_photo_id to null on delete, which fires the trigger above (update of cover_photo_id)

-- a cover may be shown publicly when the photo would be public apart from the gallery being published
create function app.cover_is_public(event uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.events e join public.gallery_photos p on p.id = e.cover_photo_id
    where e.id = event and p.review = 'approved' and p.faces_status in ('none', 'consented')
      and not exists (select 1 from public.photo_faces f left join public.persons pe on pe.id = f.person_id
                      where f.photo_id = p.id and (f.identity = 'unknown' or not f.confirmed
                                                   or (f.identity = 'person' and not pe.photo_consent)))) $$;
```

- The gallery photo is the single source: deleting it removes the cover; tagging it decides
  public use. The photo stays in the gallery (it's a real photo of the event); for future events
  the gallery exists before the event (`galleryForEvent` creates it) and holds only the cover until
  the event happens.
- **Access:** setting `cover_photo_id` is an update of `events` → `events.write` (existing policy).
  Uploading the photo uses the gallery upload rules (`app.can_upload_photos`: galleries.write,
  events.write, group leaders). Choosing a cover therefore needs `events.write`; group leaders can
  upload photos but not change the event (same as editing the event today).
- **Reviewing:** a cover uploaded by someone with `galleries.write` is approved right away (set
  `review = 'approved'` in the same request, they're allowed to). Otherwise it waits for review like
  any photo; until then it shows inside the app but not publicly.

## Upload and choice (UI)

`components/calendar/EventCover.vue`, used in the event page header and in `EventEditDialog`:

- **In `EventEditDialog`** (new events too): a section "Titelbild" with
  - the current cover as a 16:6 preview (or an empty dashed box "Kein Titelbild"),
  - "Bild hochladen" (file input, one image): the event is saved first if it's new (the dialog's
    save already returns the id; upload after save, then update `cover_photo_id`), the image goes
    through `uploadPhoto()` into the event's gallery (resized 2048/480 px, EXIF time, photographer =
    uploader) and becomes the cover;
  - "Aus der Galerie wählen" (only when the event has a gallery with photos): a dialog with the
    gallery's thumbnails (`PhotoGrid`, single selection) → sets `cover_photo_id`;
  - "Entfernen" (sets `cover_photo_id = null`; the photo stays in the gallery);
  - a vertical focus slider "Bildausschnitt" (0–1, `cover_focus_y`) with live preview of the banner
    crop (`object-position: 50% <focus*100>%`).
- **In the gallery page** (selection mode, one photo selected): button "Als Titelbild des Termins"
  next to the existing "Titelbild" (gallery cover) for `events.write`.

## Where the cover shows

| Place | Size | Source |
|---|---|---|
| Event page (`pages/calendar/Event.vue`) | banner above the main card, aspect 21:9, max 320 px high, rounded top, `object-position` from focus | `cover_path` (signed URL, bucket `gallery`) |
| Calendar list (`pages/calendar/Index.vue`) | the 40 px date avatar gets the cover thumbnail as background with the date on a dark scrim; without cover as now | `cover_thumb_path` |
| Home (upcoming events, open registrations) | 48 px rounded thumbnail at the start of the list item | `cover_thumb_path` |
| Chronik (plan 05c/d) | list thumbnail 64×48, entry header banner | as above |
| Public registration page | banner on top **only if** `app.cover_is_public(event)` | the API signs the URL |

Signed URLs: thumbnails of all listed events in one `signedUrls('gallery', paths)` call per list.

Public registration API (`deploy/api/src/routes/registrations.js`, GET): if
`app.cover_is_public(event.id)`, sign `cover_path` for 1 h (like `public.js` does for galleries) and
return `cover: { url, focus_y }`; else `cover: null`. Show it in `pages/public/Registration.vue`
above the title (21:9, rounded).

## Tests

- pgTAP `cover.test.sql`: setting `cover_photo_id` copies the paths; deleting the photo clears them;
  `cover_is_public` is false while the photo is unreviewed, untagged-unfinished or shows someone
  without consent, true when finished with consent; only `events.write` sets the cover.
- e2e (in `12-chronik.mjs` or `15-cover.mjs`): the stafue creates a future event with registration,
  uploads a cover in the dialog, sees the banner on the event page and the thumbnail in the
  calendar list; the public registration page shows **no** cover until the photo is approved and
  finished as "Keine Personen erkennbar", then shows it; choosing another photo from the gallery
  replaces it.

## Acceptance

- Upload or choose a cover; it appears in all listed places with a sensible crop.
- Public pages show a cover only when the consent rules allow it.
