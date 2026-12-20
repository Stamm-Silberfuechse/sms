# 03 A member's photo page

## Goal

Every member (and their guardians) can look at all photos they are tagged on, on a page of its
own, reached from a chip next to the member's labels (status chip, group chips) at the top of the
member page. Taggers and gallery managers see it for everyone.

Depends on: photo tagging (done, migration 0017). Uses the photographer/capture time of plan 05
when it exists (show them if the columns are there; the page works without them).

## Data and access

No new tables. Tags are readable (RLS of `photo_faces`) by `faces.read`, `galleries.write` and the
tagged person's family (`app.can_act_for`). Gallery photos are readable by all members.

Add one RPC for the count and the page (fewer round trips, consistent ordering):

```sql
-- migration 0022_person_photos.sql
create function public.person_photos(person uuid)
returns table (photo_id uuid, gallery_id uuid, gallery_title text, event_id uuid, event_starts_at timestamptz,
               thumbnail_path text, path text, taken_at timestamptz, review public.photo_review,
               faces_status public.photo_faces_status, faces_checked boolean, gallery_published boolean)
language sql stable security invoker set search_path = '' as $$
  select p.id, g.id, g.title, g.event_id, e.starts_at, p.thumbnail_path, p.path, p.taken_at, p.review,
         p.faces_status, p.faces_checked, g.published
  from public.photo_faces f
  join public.gallery_photos p on p.id = f.photo_id
  join public.galleries g on g.id = p.gallery_id
  left join public.events e on e.id = g.event_id
  where f.person_id = person and f.confirmed and p.review <> 'blocked'
  order by coalesce(p.taken_at, p.created_at) desc $$;
grant execute on function public.person_photos(uuid) to authenticated;
```

`security invoker` on purpose: RLS of `photo_faces` decides; someone without access gets an
empty list. (pgTAP: the family sees the rows, an unrelated member gets none.)

## Route and page

- Route: `{ path: 'mitglieder/:id/fotos', name: 'member-photos', component: () => import('@/pages/members/Photos.vue') }`
  (no `meta.permissions`: access is decided by the data; a viewer without access sees the empty state).
- `src/pages/members/Photos.vue`:
  - `PageTitle` with `:back="{ name: 'member', params: { id } }"` and title `Fotos von <Vorname>`
    (for one's own person: "Meine Fotos").
  - **Consent banner** (`v-alert` tonal, like `PersonPhotos.vue`): with consent green
    "Fotoerlaubnis erteilt: Fotos mit X dürfen veröffentlicht werden (N öffentlich)."; without:
    warning "Keine Fotoerlaubnis: Fotos mit X bleiben privat – nur Mitglieder sehen sie." If the
    viewer may edit the person (`session.can('persons.write') || session.canActFor(id)`), a button
    in the alert's append slot: "Fotoerlaubnis erteilen" / "Fotoerlaubnis zurückziehen", with a
    `confirm()` explaining the effect ("Fotos, auf denen X markiert ist, können dann öffentlich
    gezeigt werden, sobald ihre Galerie veröffentlicht ist." / "… werden sofort nicht mehr
    öffentlich gezeigt."), then `update persons set photo_consent` and reload.
  - **Toolbar:** year filter chips (years present, newest first, "Alle"), `TileZoom`, and a
    text "N Fotos aus M Galerien".
  - **Body:** photos grouped by gallery (newest gallery first). Each group: a header row with the
    gallery title (link to `{ name: 'gallery', params: { id }, query: { foto } }` of its first
    photo), the event date (`formatRange`) and the count; then a `PhotoGrid` with that group's
    photos (pass `badges` like the gallery page does, computed with `publicState(photo,
    gallery_published, null, new Map())`, so the family sees which photos are public).
  - Clicking a photo opens one `PhotoLightbox` over **all** photos of the page (flattened in
    display order), with signed URLs loaded on demand (`@need`), download button included.
  - Empty state: "Auf noch keinem Foto markiert." (and for viewers without access the same text).
- The existing card `components/members/PersonPhotos.vue` on the member page stays as the
  preview; its title becomes a link "Alle anzeigen" to the new page (append slot of `v-card-item`).

## The link next to the labels

In `Member.vue`, the header card shows `StatusChip` and `GroupChip`s. Add after them:

```vue
<v-chip
  v-if="photoCount > 0"
  prepend-icon="mdi-image-multiple-outline"
  :to="{ name: 'member-photos', params: { id: person.id } }"
  variant="tonal"
>
  {{ photoCount }} {{ photoCount === 1 ? 'Foto' : 'Fotos' }}
</v-chip>
```

`photoCount`: one `select count` on `photo_faces` (`head: true, count: 'exact'`, `person_id = id`,
`confirmed = true`) in `load()`; RLS makes it 0 for viewers without access, so the chip simply
doesn't show for them.

Also link the page from "Mein Verlauf" (`pages/History.vue`): a `v-btn` "Fotos" with the same
route under the person's name, shown when the count > 0.

## Tests

- pgTAP (`deploy/db/tests/photo_tags.test.sql` or a new file): `person_photos()` returns the
  tagged photos for the family and for `faces.read`, nothing for an unrelated member, never
  blocked photos.
- e2e: extend `10-photo-tags.mjs`: after tagging, the stafue opens the kid's member page, sees the
  chip "1 Foto", follows it, sees the photo in a group with the gallery title, opens the
  lightbox. The parent (who acts for the kid) sees the same chip and page; toggling consent from
  the page (parent) changes the public count (use `fetch(..., { cache: 'no-store' })` on the
  public API as in the spec).

## Acceptance

- Chip next to the labels with the right count; page grouped by gallery, year filter, lightbox
  over all, consent banner with toggle for those who may edit.
- Nobody without access learns about tags (count 0, empty page).
