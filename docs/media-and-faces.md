# Photos, storage and face recognition

Status (October 2026): galleries, avatars and publishing with consent are built. Face
recognition and object storage (S3) are planned; this document is the plan. Everything runs on
the platform's own server; no photo or face data goes to outside services.

## What exists

| Part | How |
|---|---|
| Upload | In the browser: each photo is shrunk to 2048 px (JPEG q85, ~0.4–0.8 MB) plus a 480 px thumbnail (~40 KB); the original never leaves the device. EXIF capture date read client-side (`src/utils/images.ts`). |
| Storage | Supabase Storage, file backend on the server's disk (`sms-dev_storage-data` volume), private buckets: `gallery`, `avatars`, `events`, `fundsachen`, `mail-attachments`. Browsers get 1 h signed links. |
| Galleries | One per event (`galleries`, `gallery_photos`), uploads by gallery managers (`galleries.write`), event managers and group leaders. Review: `review` (pending/approved/blocked) and `faces_status` (unchecked/none/consented/unconsented). |
| Consent | `persons.photo_consent` (+ date), set by the person, a guardian or the member admins. |
| Publishing | A photo is public only if `app.photo_is_public()`: gallery published, photo approved, `faces_status` none/consented, and no face in `photo_faces` belongs to a person without consent. The public page (`/galerie/<slug>`) gets only those photos, through `sms-api` (`/api/public/galleries/:slug`), as 1 h signed links. |
| Tagging | Roles with `faces.write` (here: Administration, Stammesführung, Führungsrunde) tag people on the tagging page (`/fotos/<gallery>/personen`): a box around a face plus the person, or the person without a box; "Unbekannte Person" (blocks publishing), "Nicht erkennbar" (doesn't); "Fertig" finishes a photo (`faces_checked`). `photo_faces` (identity person/unknown/unrecognizable, optional box, source manual/auto, confidence, confirmed). |
| Decision | `faces_status` is derived (migration 0017), never set by hand: anyone unknown or tagged without photo consent → `unconsented`; unconfirmed suggestion or not finished → `unchecked`; else `consented` / `none`. A change of someone's photo consent updates all their photos at once. The app explains the decision in words (`src/utils/photoPublic.ts`) on the grid, in the full view, on the tagging page and on the member page. |

Face recognition is meant to take over most of the tagging, never to publish on its own: its
faces arrive with `source = 'auto'` and `confirmed = false` (shown dashed as "Vorschlag" on the
tagging page, one click to confirm), and a photo stays `unchecked` until a person confirms them.

## Face recognition

### Legal frame (GDPR)

Comparing faces to identify people is processing of **biometric data** (Art. 9 GDPR) and needs
**explicit consent** of each person (for children: the guardians). It must be separate from
the photo consent:

- `photo_consent`: may appear in published photos (exists).
- `face_consent` (new): the platform may recognize this person's face to sort photos and check
  publishing. Without it, the person is never matched; their faces stay "unknown".

Face **detection** alone (finding that there is a face, without identifying whom) creates no
biometric template and is what makes "unknown face → don't publish" possible for everyone.
Withdrawing `face_consent` deletes that person's face data immediately (trigger).

### Pipeline

```
upload ──> gallery_photos (insert) ──> face_jobs (queue, pgmq or table)
                                            │
                     face worker (Python, ONNX Runtime CPU, own container)
                     1. download the 2048 px version (service key, storage API)
                     2. detect faces: OpenCV YuNet          (Apache-2.0)
                     3. embed each face: OpenCV SFace       (Apache-2.0), 128-d
                     4. match against face_references of persons with face_consent
                        (pgvector cosine distance, threshold ~0.36 as recommended for SFace)
                     5. write photo_faces (box, person_id, confidence, source 'auto')
                     6. set faces_status:
                          no face of usable size            -> none
                          all faces matched, all consented  -> consented
                          any matched person w/o consent    -> unconsented
                          any unknown face                  -> unchecked (a person decides)
```

- Models: YuNet + SFace from the OpenCV Zoo are small (≈ 0.3 MB + 37 MB), license-clean and
  fast on CPU (≈ 10 ms per image for detection, ≈ 10 ms per face). InsightFace models are more
  accurate but their pretrained weights are licensed for non-commercial research only; avoid
  them for an open-source platform.
- Capacity on this server (4 vCPU, no GPU): with one CPU core and `nice`, several thousand
  photos per hour; memory ~300 MB. Uploads of a weekend camp (~500 photos) are done in minutes.
- References: a person's avatar (if it shows one face) and every face a reviewer assigns by hand.
  More references give better matches; each is one row in `face_references`.
- Review UI: boxes over the photo, each with the suggested person; the reviewer confirms,
  corrects, or marks "Fremde Person"/"nicht erkennbar". Confirmed faces become references.
- Blurring (optional, phase 3): instead of blocking a photo with an unknown or unconsented face,
  the worker writes a published variant with those faces blurred (`path_public`), and the public
  page serves that file.

### Data model additions (migration when building it)

```sql
create extension vector;                          -- available in the supabase/postgres image (0.8)
alter table persons add column face_consent boolean not null default false,
                    add column face_consent_at timestamptz;
alter table photo_faces add column embedding vector(128);
create table face_references (person_id uuid references persons on delete cascade,
                              embedding vector(128) not null, source_face uuid, created_at timestamptz);
create index on face_references using hnsw (embedding vector_cosine_ops);
-- trigger: face_consent -> false deletes face_references and unlinks photo_faces of that person
-- RLS: photo_faces, face_references only for galleries.write; the worker uses service_role
```

### Milestones

1. Detection only (no consent needed): boxes in the review UI, `none` set automatically for
   photos without faces. Already removes a large share of manual work (landscapes, group gear).
2. `face_consent` in the member page and the registration, references, matching, automatic
   `consented`/`unconsented`.
3. Blurred public variants; "find photos of my child" for guardians (only own children, only
   with face consent).

## Storage on S3

The disk has room for years of photos (≈ 0.6 MB per photo incl. thumbnail: 10 000 photos ≈
6 GB; the server has ~49 GB free), so S3 is not urgent. Reasons to move photos to object
storage anyway: the server disk stays small and fast to back up, storage grows without
resizing the server, and a second copy can live in another data center.

**Recommendation:** an S3-compatible object storage in the EU, ideally the same provider and
location as the server (Hetzner Object Storage, Nuremberg/Falkenstein): no egress between server
and bucket, data stays in Germany. Supabase Storage supports S3 natively, so the app and the
access rules don't change:

```yaml
# deploy/compose.yaml, storage service
STORAGE_BACKEND: s3
GLOBAL_S3_BUCKET: sms-media
GLOBAL_S3_ENDPOINT: https://nbg1.your-objectstorage.com
GLOBAL_S3_FORCE_PATH_STYLE: "true"
REGION: nbg1
AWS_ACCESS_KEY_ID: ${S3_ACCESS_KEY}
AWS_SECRET_ACCESS_KEY: ${S3_SECRET_KEY}
```

Migration (one evening, during little use):
1. Create a private bucket (no public access, versioning on), an access key limited to it.
2. Copy all objects from the file backend to S3 with the same keys (a script that lists
   `storage.objects` and copies through the storage API, or `rclone copy` of the volume with
   the key layout the S3 backend expects), compare counts and checksums.
3. Switch `STORAGE_BACKEND`, restart `storage`, spot-check signed links, keep the old volume
   read-only for a month.
4. Backups: bucket versioning + a weekly `rclone sync` of the bucket into the existing Backrest
   repository (or a replicated second bucket in another location).

Optionally keep the **originals** too (cold, in S3 only): better material for face recognition
and for future derivatives (e.g. 4K, AVIF). That needs an upload path that sends the original
as well, roughly ten times the storage.

## Image optimization

- Done: client-side resize (2048 px / 480 px), avatars as 512 px squares, lazy-loaded thumbnails.
- Next: WebP thumbnails (`canvas.toBlob('image/webp')`, ~30 % smaller; Safari supports encoding
  since 17), `srcset` with a third size (960 px) for the lightbox on phones.
- Server-side transformation (imgproxy, Supabase image transformation) is deliberately off: it
  costs memory and isn't needed while the browser produces the sizes.
