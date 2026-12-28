<template>
  <v-container max-width="1400">
    <PageTitle :back="{ name: 'galleries', query: event ? { jahr: new Date(event.starts_at).getFullYear() } : {} }" :title="gallery?.title ?? 'Fotos'">
      <ChangeHistoryDialog
        v-if="gallery && canSeeFaces"
        :names="personNames"
        :subject-id="gallery.id"
        subject-type="gallery"
        :title="gallery.title"
      >
        <template #activator="{ props }">
          <v-btn v-bind="props" icon="mdi-history" title="Änderungen" variant="text" />
        </template>
      </ChangeHistoryDialog>

      <v-btn
        v-if="gallery && tagger && photos.length > 0"
        prepend-icon="mdi-account-box-multiple-outline"
        :to="{ name: 'gallery-tag', params: { id: gallery.id } }"
        variant="tonal"
      >
        Personen markieren<span v-if="openCount" class="ml-1">({{ openCount }} offen)</span>
      </v-btn>

      <PhotoUploadButton v-if="gallery && canUpload(session)" :resolve-gallery="currentGallery" @uploaded="load" />
    </PageTitle>

    <div v-if="loading" class="d-flex justify-center pt-8">
      <v-progress-linear
        color="primary"
        height="6"
        indeterminate
        rounded
        style="max-width: 200px;"
      />
    </div>

    <template v-else-if="gallery">
      <EventCoverBanner v-if="event?.cover_path" :focus="event.cover_focus_y" :path="event.cover_path" />

      <v-card v-if="event" class="mb-4" variant="flat">
        <v-card-text class="d-flex flex-column ga-2">
          <!-- date and place each on a line of their own (#101) -->
          <div class="d-flex flex-column align-start ga-1 text-body-large" data-test="when-where">
            <span class="d-flex align-center ga-2"><v-icon color="primary" icon="mdi-calendar-outline" />{{ formatRange(event) }}</span>

            <router-link
              v-if="event.location"
              class="d-flex align-center ga-2 text-high-emphasis text-decoration-none"
              :to="{ name: 'event', params: { id: event.id } }"
            >
              <v-icon color="primary" icon="mdi-map-marker-outline" />{{ event.location }}
            </router-link>
          </div>

          <div v-if="event.groups.length > 0" class="d-flex flex-wrap ga-1">
            <GroupChip v-for="g in event.groups" :key="g" :group-id="g" />
          </div>

          <div v-if="photographers.length > 0" class="text-body-medium text-medium-emphasis">
            <v-icon icon="mdi-camera-outline" size="18" /> Fotos: {{ photographers.join(', ') }}
          </div>

          <div class="d-flex flex-wrap ga-2">
            <v-btn
              prepend-icon="mdi-calendar-outline"
              size="small"
              :to="{ name: 'event', params: { id: event.id } }"
              variant="tonal"
            >
              Zum Termin
            </v-btn>

            <v-btn
              v-if="!event.report_html && canWriteReport"
              prepend-icon="mdi-text-box-edit-outline"
              size="small"
              variant="tonal"
              @click="report?.open()"
            >
              Fahrtenbericht schreiben
            </v-btn>
          </div>
        </v-card-text>
      </v-card>

      <EventReport
        v-if="event"
        ref="report"
        :can-write="canWriteReport"
        class="mb-4"
        :event="event"
        @saved="loadEntry"
      />

      <v-card v-if="reviewer" class="mb-4" variant="flat">
        <v-card-text class="d-flex flex-wrap align-center ga-4">
          <v-switch
            color="success"
            :label="gallery.published ? 'Veröffentlicht' : 'Nicht veröffentlicht'"
            :model-value="gallery.published"
            @update:model-value="setPublished"
          />

          <div class="text-body-medium text-medium-emphasis flex-grow-1" style="min-width: 240px;">
            Öffentlich sichtbar sind nur freigegebene Fotos, deren Personen fertig markiert sind und die alle eine
            Fotoerlaubnis haben: <strong>{{ publicCount }}</strong> von {{ photos.length }}.
            <span v-if="openCount">{{ openCount }} {{ openCount === 1 ? 'ist' : 'sind' }} noch nicht fertig markiert.</span>
          </div>

          <v-btn v-if="gallery.published" prepend-icon="mdi-link-variant" variant="tonal" @click="copy(publicLink, 'Öffentlicher Link kopiert')">
            Link kopieren
          </v-btn>
        </v-card-text>
      </v-card>

      <v-card variant="flat">
        <div class="d-flex flex-wrap align-center ga-2 pa-3">
          <FilterChips
            v-model="filter"
            :items="[
              { title: `Alle (${photos.length})`, value: 'all' },
              ...(reviewer ? [
                { title: `Ungeprüft (${countOf('pending')})`, value: 'pending' },
                { title: `Freigegeben (${countOf('approved')})`, value: 'approved' },
                { title: `Gesperrt (${countOf('blocked')})`, value: 'blocked' },
              ] : []),
            ]"
            mandatory
          />

          <v-spacer />
          <TileZoom v-if="layout === 'grid'" />

          <v-btn-toggle v-model="layout" density="compact" mandatory variant="outlined">
            <v-btn aria-label="Wand" icon="mdi-view-compact-outline" value="wall" />
            <v-btn aria-label="Raster" icon="mdi-view-grid-outline" value="grid" />
          </v-btn-toggle>

          <v-btn v-if="canSelect" :prepend-icon="selecting ? 'mdi-close' : 'mdi-checkbox-multiple-outline'" variant="text" @click="toggleSelecting">
            {{ selecting ? 'Fertig' : 'Auswählen' }}
          </v-btn>
        </div>

        <v-expand-transition>
          <div v-if="selecting" class="d-flex flex-wrap align-center ga-2 px-3 pb-3">
            <span class="text-body-medium mr-2">{{ selection.size }} ausgewählt</span>
            <v-btn size="small" variant="text" @click="selectAll">Alle</v-btn>

            <template v-if="reviewer">
              <v-btn
                :disabled="selection.size === 0"
                prepend-icon="mdi-check"
                size="small"
                variant="tonal"
                @click="bulk({ review: 'approved' })"
              >Freigeben</v-btn>

              <v-btn
                :disabled="selection.size === 0"
                prepend-icon="mdi-cancel"
                size="small"
                variant="tonal"
                @click="bulk({ review: 'blocked' })"
              >Sperren</v-btn>

              <v-btn
                :disabled="selection.size !== 1"
                prepend-icon="mdi-image-frame"
                size="small"
                variant="tonal"
                @click="setCover"
              >Titelbild</v-btn>

              <v-btn
                v-if="gallery.event_id && session.can('events.write')"
                :disabled="selection.size !== 1"
                prepend-icon="mdi-calendar-star"
                size="small"
                variant="tonal"
                @click="setEventCover"
              >Als Titelbild des Termins</v-btn>
            </template>

            <v-btn
              v-if="tagger"
              :disabled="selection.size === 0"
              prepend-icon="mdi-account-check-outline"
              size="small"
              title="Für Fotos ohne erkennbare Personen, oder wenn alle markiert sind"
              variant="tonal"
              @click="finishSelected"
            >Personen fertig</v-btn>

            <PhotoBulkMeta v-if="reviewer" :photos="selected()" @changed="load" />

            <v-btn
              :disabled="selection.size === 0"
              prepend-icon="mdi-delete-outline"
              size="small"
              variant="text"
              @click="removeSelected"
            >Löschen</v-btn>
          </div>
        </v-expand-transition>

        <v-card-text v-if="shown.length === 0" class="text-medium-emphasis">Keine Fotos.</v-card-text>

        <v-card-text v-else class="pt-0">
          <component
            :is="layout === 'wall' ? PhotoWall : PhotoGrid"
            v-model:selection="selection"
            :badges="badges"
            :photos="shown"
            :selecting="selecting"
            :urls="urls"
            @open="i => { index = i; lightbox = true }"
          />
        </v-card-text>
      </v-card>

      <PhotoLightbox
        v-model="lightbox"
        v-model:index="index"
        info
        :people="people"
        :photos="shown"
        :public-text="publicTexts"
        :urls="urls"
        @changed="load"
        @need="more"
      >
        <template v-if="reviewer || canSeeFaces" #actions="{ photo }">
          <v-chip
            v-if="photo"
            class="mr-1 d-none d-sm-flex"
            :color="TONES[stateOf(photo).tone].color"
            :prepend-icon="TONES[stateOf(photo).tone].icon"
            size="small"
            :title="stateOf(photo).reasons.join(' · ')"
            variant="flat"
          >
            {{ TONES[stateOf(photo).tone].label }}
          </v-chip>

          <v-btn
            v-if="photo && tagger"
            icon="mdi-account-box-multiple-outline"
            title="Personen markieren"
            :to="{ name: 'gallery-tag', params: { id: gallery.id }, query: { foto: photo.id } }"
            variant="text"
          />

          <template v-if="photo && reviewer">
            <v-chip class="mr-2" :color="PHOTO_REVIEW[photo.review as PhotoReview].color" size="small" variant="flat">
              {{ PHOTO_REVIEW[photo.review as PhotoReview].label }}
            </v-chip>

            <v-btn icon="mdi-check" title="Freigeben" variant="text" @click="update([photo], { review: 'approved' })" />
            <v-btn icon="mdi-cancel" title="Sperren" variant="text" @click="update([photo], { review: 'blocked' })" />
          </template>
        </template>
      </PhotoLightbox>

      <div v-if="neighbours.previous || neighbours.next" class="d-flex justify-space-between ga-2 mt-6">
        <v-btn
          v-if="neighbours.previous"
          prepend-icon="mdi-chevron-left"
          :to="entryTarget(neighbours.previous)"
          variant="text"
        >
          {{ neighbours.previous.title }}
        </v-btn>

        <v-spacer />

        <v-btn
          v-if="neighbours.next"
          append-icon="mdi-chevron-right"
          :to="entryTarget(neighbours.next)"
          variant="text"
        >
          {{ neighbours.next.title }}
        </v-btn>
      </div>
    </template>
  </v-container>
</template>

<script lang="ts" setup>
  import type { Event, Gallery, GalleryPhoto, PhotoFace, PhotoReview, TaggablePerson } from '@/types/db'
  import type { ChronikEntry } from '@/utils/chronik'
  import { computed, onMounted, ref, watch } from 'vue'
  import { useRoute } from 'vue-router'
  import EventCoverBanner from '@/components/calendar/EventCoverBanner.vue'
  import EventReport from '@/components/calendar/EventReport.vue'
  import ChangeHistoryDialog from '@/components/ChangeHistoryDialog.vue'
  import PhotoBulkMeta from '@/components/gallery/PhotoBulkMeta.vue'
  import PhotoGrid from '@/components/gallery/PhotoGrid.vue'
  import PhotoLightbox from '@/components/gallery/PhotoLightbox.vue'
  import PhotoUploadButton from '@/components/gallery/PhotoUploadButton.vue'
  import PhotoWall from '@/components/gallery/PhotoWall.vue'
  import TileZoom from '@/components/gallery/TileZoom.vue'
  import GroupChip from '@/components/groups/GroupChip.vue'
  import PageTitle from '@/components/PageTitle.vue'
  import FilterChips from '@/components/ui/FilterChips.vue'
  import { useClipboard } from '@/composables/clipboard'
  import { confirm } from '@/composables/confirm'
  import { useNotify } from '@/composables/notify'
  import { describeError, supabase } from '@/plugins/supabase'
  import { useSessionStore } from '@/stores/session'
  import { PHOTO_REVIEW } from '@/types/db'
  import { formatRange } from '@/utils/events'
  import { canUpload, deletePhotos } from '@/utils/gallery'
  import { variantPath } from '@/utils/images'
  import { publicState, TONES } from '@/utils/photoPublic'
  import { signedUrls } from '@/utils/storage'

  const route = useRoute()
  const session = useSessionStore()
  const notify = useNotify()
  const { copy } = useClipboard()

  const gallery = ref<Gallery | null>(null)
  type EntryEvent = Event & { groups: string[] }
  const event = ref<EntryEvent | null>(null)
  const photographers = ref<string[]>([])
  const neighbours = ref<{ previous: ChronikEntry | null, next: ChronikEntry | null }>({ previous: null, next: null })
  const layout = ref<'wall' | 'grid'>((() => {
    try {
      return localStorage.getItem('sms-gallery-layout') === 'grid' ? 'grid' : 'wall'
    } catch {
      return 'wall'
    }
  })())
  watch(layout, v => {
    try {
      localStorage.setItem('sms-gallery-layout', v)
    } catch {
      // not remembered
    }
  })
  const entryTarget = (e: ChronikEntry) => e.gallery_id ? { name: 'gallery', params: { id: e.gallery_id } } : { name: 'event', params: { id: e.event_id } }
  const photos = ref<GalleryPhoto[]>([])
  const urls = ref<Record<string, string>>({})
  // the wall shows the 1024 px copy (sharp on retina screens), the grid the 480 px thumbnail; older uploads only have the thumbnail
  const previewPaths = (p: GalleryPhoto) => layout.value === 'wall' ? [p.thumbnail_path, variantPath(p.path, 'md')] : [p.thumbnail_path]
  watch(layout, async () => {
    urls.value = { ...urls.value, ...await signedUrls('gallery', photos.value.flatMap(x => previewPaths(x))) }
  })
  const loading = ref(true)
  const filter = ref<'all' | PhotoReview>('all')
  const selecting = ref(false)
  const selection = ref(new Set<string>())
  const lightbox = ref(false)
  const index = ref(0)

  const reviewer = computed(() => session.can('galleries.write'))
  // tagging people (faces.write) and seeing who is on the photos (faces.read, reviewers)
  const tagger = computed(() => session.can('faces.write'))
  const canSeeFaces = computed(() => session.can('faces.read') || reviewer.value)
  const faces = ref<PhotoFace[]>([])
  const persons = ref<TaggablePerson[]>([])
  const personNames = computed(() => new Map(persons.value.map(p => [p.id, `${p.first_name} ${p.last_name}`])))
  const personById = computed(() => new Map(persons.value.map(p => [p.id, p])))
  const facesByPhoto = computed(() => {
    const map = new Map<string, PhotoFace[]>()
    for (const f of faces.value) {
      map.set(f.photo_id, [...map.get(f.photo_id) ?? [], f])
    }
    return map
  })

  /** public or not, and why; the tags are known to taggers and reviewers only */
  function stateOf (p: GalleryPhoto) {
    return publicState(p, !!gallery.value?.published,
                       canSeeFaces.value ? facesByPhoto.value.get(p.id) ?? [] : null, personById.value)
  }
  const badges = computed(() => reviewer.value || canSeeFaces.value
    ? Object.fromEntries(photos.value.map(p => {
      const state = stateOf(p)
      const tone = TONES[state.tone]
      const people = (facesByPhoto.value.get(p.id) ?? []).filter(f => f.identity === 'person').length
      return [p.id, { icon: tone.icon, color: tone.color, title: state.summary, count: people || undefined }]
    }))
    : undefined)
  const openCount = computed(() => photos.value.filter(p => !p.faces_checked && p.review !== 'blocked').length)
  // names under the photo in the full view
  const publicTexts = computed(() => reviewer.value || canSeeFaces.value
    ? Object.fromEntries(photos.value.map(p => [p.id, [TONES[stateOf(p).tone].label, ...stateOf(p).reasons].join(' · ')]))
    : undefined)
  const people = computed(() => Object.fromEntries([...facesByPhoto.value.entries()].map(([id, list]) => [id, list
    .filter(f => f.identity === 'person' && f.person_id && personById.value.get(f.person_id))
    .map(f => personById.value.get(f.person_id!)!.first_name)
    .join(', ')])))
  const canSelect = computed(() => reviewer.value || photos.value.some(p => p.created_by === session.me?.account_id))
  const shown = computed(() => photos.value.filter(p =>
    (filter.value === 'all' ? (reviewer.value || p.review !== 'blocked') : p.review === filter.value)))
  // public now, or as soon as the gallery is published
  const publicCount = computed(() => photos.value.filter(p => ['public', 'ready'].includes(stateOf(p).tone)).length)
  const publicLink = computed(() => `${location.origin}/galerie/${encodeURIComponent(gallery.value!.public_slug)}`)
  const countOf = (r: PhotoReview) => photos.value.filter(p => p.review === r).length

  async function currentGallery () {
    return gallery.value!
  }

  async function load () {
    const id = route.params.id as string
    const [g, p] = await Promise.all([
      supabase.from('galleries').select('*').eq('id', id).maybeSingle(),
      supabase.from('gallery_photos').select('*').eq('gallery_id', id).order('taken_at'),
    ])
    loading.value = false
    if (g.error || p.error) {
      notify.error(describeError(g.error ?? p.error))
      return
    }
    gallery.value = g.data as Gallery | null
    photos.value = (p.data ?? []) as GalleryPhoto[]
    urls.value = { ...urls.value, ...await signedUrls('gallery', photos.value.flatMap(x => previewPaths(x))) }
    loadEntry()
    loadPhotographers()
    if (canSeeFaces.value) {
      await loadFaces(id)
    }
    // a link to one photo (from a member's page or the tagging page): open it
    const wanted = route.query.foto as string | undefined
    const at = wanted ? shown.value.findIndex(x => x.id === wanted) : -1
    if (at !== -1) {
      index.value = at
      lightbox.value = true
    }
  }

  /** the event of this gallery (the Chronik entry), who took the photos, and the entries before and after */
  const report = ref<{ open: () => void } | null>(null)
  // leaders of the event's groups and event editors write the report (as on the event page)
  const canWriteReport = computed(() => session.can('events.write') || !!event.value?.groups.some(g => session.ledGroups.has(g)))

  async function loadEntry () {
    event.value = null
    neighbours.value = { previous: null, next: null }
    const eventId = gallery.value?.event_id
    if (!eventId) {
      return
    }
    const { data } = await supabase.from('events')
      .select('id, organization_id, title, starts_at, ends_at, all_day, location, cover_path, cover_focus_y, report_html, report_author_person_id, report_author_name, report_public, report_updated_at, event_groups(group_id)')
      .eq('id', eventId)
      .maybeSingle()
    if (!data) {
      return
    }
    const { event_groups, ...rest } = data as typeof data & { event_groups: Array<{ group_id: string }> }
    event.value = { ...rest, groups: event_groups.map(g => g.group_id) } as EntryEvent
    const year = new Date(data.starts_at).getFullYear()
    const list = await supabase.rpc('chronik', { org: session.org!.id, year })
    const entries = (list.data ?? []) as ChronikEntry[]
    const at = entries.findIndex(e => e.event_id === eventId)
    neighbours.value = { previous: entries[at - 1] ?? null, next: at === -1 ? null : entries[at + 1] ?? null }
  }

  async function loadPhotographers () {
    const ids = [...new Set(photos.value.flatMap(p => p.photographer_person_id ? [p.photographer_person_id] : []))]
    const names = new Set(photos.value.map(p => p.photographer_name).filter(Boolean))
    if (ids.length > 0) {
      const { data } = await supabase.from('persons').select('first_name, last_name').in('id', ids)
      for (const p of data ?? []) {
        names.add(`${p.first_name} ${p.last_name.slice(0, 1)}.`)
      }
    }
    photographers.value = [...names].toSorted()
  }

  async function loadFaces (galleryId: string) {
    const [f, t] = await Promise.all([
      supabase.from('photo_faces').select('*, gallery_photos!inner(gallery_id)').eq('gallery_photos.gallery_id', galleryId),
      session.can('faces.read') ? supabase.rpc('taggable_persons', { org: session.org!.id }) : Promise.resolve({ data: [] }),
    ])
    faces.value = ((f.data ?? []) as (PhotoFace & { gallery_photos: unknown })[]).map(({ gallery_photos: _, ...face }) => face)
    persons.value = (t.data ?? []) as TaggablePerson[]
  }

  /** "Personen fertig": the selected photos are fully tagged (or show nobody) */
  async function finishSelected () {
    const ids = [...selection.value]
    const { error } = await supabase.rpc('set_faces_checked', { photos: ids, checked: true })
    if (error) {
      notify.error(describeError(error))
      return
    }
    const { data } = await supabase.from('gallery_photos').select('id, faces_status, faces_checked').in('id', ids)
    for (const row of data ?? []) {
      Object.assign(photos.value.find(x => x.id === row.id) ?? {}, row)
    }
    notify.success(ids.length === 1 ? 'Personen fertig markiert' : `${ids.length} Fotos fertig markiert`)
  }

  async function more (paths: string[]) {
    urls.value = { ...urls.value, ...await signedUrls('gallery', paths) }
  }

  function toggleSelecting () {
    selecting.value = !selecting.value
    selection.value = new Set()
  }

  function selectAll () {
    selection.value = new Set(shown.value.filter(p => reviewer.value || p.created_by === session.me?.account_id).map(p => p.id))
  }

  const selected = () => photos.value.filter(p => selection.value.has(p.id))

  async function update (list: GalleryPhoto[], change: Partial<GalleryPhoto>) {
    const { error } = await supabase.from('gallery_photos').update(change).in('id', list.map(p => p.id))
    if (error) {
      notify.error(describeError(error))
      return
    }
    for (const p of list) {
      Object.assign(p, change)
    }
    notify.success(list.length === 1 ? 'Gespeichert' : `${list.length} Fotos geändert`)
  }

  async function bulk (change: Partial<GalleryPhoto>) {
    await update(selected(), change)
  }

  async function setCover () {
    const [photo] = selected()
    const { error } = await supabase.from('galleries').update({ cover_photo_id: photo!.id }).eq('id', gallery.value!.id)
    if (error) {
      notify.error(describeError(error))
      return
    }
    gallery.value!.cover_photo_id = photo!.id
    notify.success('Titelbild gesetzt')
  }

  async function setEventCover () {
    const [photo] = selected()
    const { error } = await supabase.from('events').update({ cover_photo_id: photo!.id }).eq('id', gallery.value!.event_id!)
    if (error) {
      notify.error(describeError(error))
      return
    }
    notify.success('Titelbild des Termins gesetzt')
  }

  async function removeSelected () {
    const list = selected()
    if (!(await confirm({ title: list.length === 1 ? 'Foto löschen' : `${list.length} Fotos löschen` }))) {
      return
    }
    try {
      await deletePhotos(list)
      photos.value = photos.value.filter(p => !selection.value.has(p.id))
      selection.value = new Set()
      notify.success('Gelöscht')
    } catch (error) {
      notify.error(describeError(error as { code?: string, message?: string }))
    }
  }

  async function setPublished (published: boolean | null) {
    const value = !!published
    if (value && !(await confirm({
      title: 'Galerie veröffentlichen?',
      text: `Jeder mit dem Link sieht dann die ${publicCount.value} freigegebenen Fotos ohne Anmeldung.`,
      action: 'Veröffentlichen',
    }))) {
      return
    }
    const { error } = await supabase.from('galleries')
      .update({ published: value, published_at: value ? new Date().toISOString() : null })
      .eq('id', gallery.value!.id)
    if (error) {
      notify.error(describeError(error))
      return
    }
    gallery.value!.published = value
    notify.success(value ? 'Veröffentlicht' : 'Nicht mehr öffentlich')
  }

  onMounted(load)
</script>
