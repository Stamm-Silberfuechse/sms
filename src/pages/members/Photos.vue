<template>
  <v-container max-width="1400">
    <PageTitle :back="{ name: 'member', params: { id } }" :title="title" />

    <v-progress-linear v-if="loading" class="mb-4" color="primary" indeterminate />

    <template v-else>
      <v-alert
        v-if="person"
        class="mb-4"
        :color="allowed.length > 0 ? 'success' : 'warning'"
        :icon="allowed.length > 0 ? 'mdi-camera-account' : 'mdi-camera-off-outline'"
        variant="tonal"
      >
        <div class="font-weight-medium">
          {{ allowed.length === 0 ? `Keine Fotoerlaubnis: Fotos mit ${person.first_name} bleiben privat – nur Mitglieder sehen sie.` : `Fotoerlaubnis erteilt für: ${allowedLabels}` }}
        </div>

        <div class="d-flex flex-wrap ga-1 mt-2">
          <v-chip
            v-for="(use, key) in USES"
            :key="key"
            :color="consentFor(person, key) ? 'success' : undefined"
            :prepend-icon="consentFor(person, key) ? 'mdi-check' : 'mdi-close'"
            size="small"
            variant="tonal"
          >{{ use.label }}</v-chip>

          <span v-if="person.photo_consent" class="text-body-small ml-1">({{ publicCount }} öffentlich auf der Website)</span>
        </div>

        <template v-if="canEditConsent" #append>
          <v-btn data-test="consent-edit" variant="tonal" @click="openConsent">Einwilligungen ändern</v-btn>
        </template>
      </v-alert>

      <v-dialog v-model="consentOpen" max-width="460">
        <v-card v-if="person" data-test="consent-dialog" title="Fotoerlaubnis">
          <v-card-text>
            <p class="mb-2">Wofür dürfen Fotos mit {{ person.first_name }} verwendet werden?</p>

            <v-switch
              v-for="(use, key) in USES"
              :key="key"
              v-model="draft[key]"
              :data-test="`consent-${key}`"
              density="compact"
              :hint="HINTS[key]"
              :label="use.label"
              persistent-hint
            />
          </v-card-text>

          <v-card-actions>
            <v-spacer />
            <v-btn @click="consentOpen = false">Abbrechen</v-btn>

            <v-btn
              color="primary"
              data-test="consent-save"
              :loading="saving"
              variant="flat"
              @click="saveConsent"
            >Speichern</v-btn>
          </v-card-actions>
        </v-card>
      </v-dialog>

      <v-card v-if="rows.length === 0" class="pa-8 text-center" variant="flat">
        <v-icon class="mb-2" color="medium-emphasis" icon="mdi-image-off-outline" size="48" />
        <p class="text-medium-emphasis">Auf noch keinem Foto markiert.</p>
      </v-card>

      <template v-else>
        <div class="d-flex flex-wrap align-center ga-2 mb-3">
          <v-chip-group v-model="year" mandatory selected-class="text-primary">
            <v-chip filter value="all" variant="outlined">Alle</v-chip>

            <v-chip
              v-for="y in years"
              :key="y"
              filter
              :value="y"
              variant="outlined"
            >
              {{ y }}
            </v-chip>
          </v-chip-group>

          <v-spacer />
          <span class="text-body-medium text-medium-emphasis">{{ shown.length }} {{ shown.length === 1 ? 'Foto' : 'Fotos' }} aus {{ groups.length }} {{ groups.length === 1 ? 'Galerie' : 'Galerien' }}</span>
          <TileZoom />
        </div>

        <v-card
          v-for="g in groups"
          :key="g.galleryId"
          class="mb-4"
          variant="flat"
        >
          <v-card-item>
            <v-card-title>
              <router-link class="text-high-emphasis" :to="{ name: 'gallery', params: { id: g.galleryId }, query: { foto: g.photos[0]!.id } }">
                {{ g.title }}
              </router-link>
            </v-card-title>

            <v-card-subtitle>
              {{ g.date ? formatDate(g.date) : '' }} · {{ g.photos.length }} {{ g.photos.length === 1 ? 'Foto' : 'Fotos' }}
            </v-card-subtitle>
          </v-card-item>

          <v-card-text class="pt-0">
            <PhotoGrid
              :badges="badges"
              :photos="g.photos"
              :urls="urls"
              @open="i => open(g.photos[i]!)"
            />
          </v-card-text>
        </v-card>
      </template>
    </template>

    <PhotoLightbox
      v-model="lightbox"
      v-model:index="index"
      :photos="flat"
      :urls="urls"
      @need="more"
    />
  </v-container>
</template>

<script lang="ts" setup>
  // All photos a member is tagged on, grouped by gallery. Whoever may see the tags (the family, those who tag,
  // gallery managers) sees them; everybody else gets an empty page. person_photos() applies the row-level security.
  import type { GalleryPhoto, Person, PhotoFacesStatus, PhotoReview } from '@/types/db'
  import { computed, onMounted, reactive, ref } from 'vue'
  import { useRoute } from 'vue-router'
  import PhotoGrid from '@/components/gallery/PhotoGrid.vue'
  import PhotoLightbox from '@/components/gallery/PhotoLightbox.vue'
  import TileZoom from '@/components/gallery/TileZoom.vue'
  import PageTitle from '@/components/PageTitle.vue'
  import { confirm } from '@/composables/confirm'
  import { useNotify } from '@/composables/notify'
  import { describeError, supabase } from '@/plugins/supabase'
  import { useSessionStore } from '@/stores/session'
  import { formatDate } from '@/utils/format'
  import { allowedUses, consentFor, publicState, TONES, type Use, USES } from '@/utils/photoPublic'
  import { signedUrls } from '@/utils/storage'

  interface Row {
    photo_id: string
    gallery_id: string
    gallery_title: string
    event_id: string | null
    event_starts_at: string | null
    thumbnail_path: string
    path: string
    taken_at: string | null
    review: PhotoReview
    faces_status: PhotoFacesStatus
    faces_checked: boolean
    gallery_published: boolean
  }

  const route = useRoute()
  const session = useSessionStore()
  const notify = useNotify()
  const id = computed(() => route.params.id as string)
  const loading = ref(true)
  const person = ref<(Pick<Person, 'first_name' | 'photo_consent' | 'photo_consent_social' | 'photo_consent_print'> & { organization_id: string }) | null>(null)
  const allowed = computed(() => (person.value ? allowedUses(person.value) : []))
  const allowedLabels = computed(() => allowed.value.map(u => USES[u].label).join(', '))
  const rows = ref<Row[]>([])
  const urls = ref<Record<string, string>>({})
  const year = ref<'all' | number>('all')
  const lightbox = ref(false)
  const index = ref(0)

  const own = computed(() => session.persons.find(p => p.self)?.id === id.value)
  const title = computed(() => own.value ? 'Meine Fotos' : `Fotos von ${person.value?.first_name ?? ''}`.trim())
  const canEditConsent = computed(() => session.can('persons.write') || session.canActFor(id.value))

  const yearOf = (r: Row) => new Date(r.taken_at ?? r.event_starts_at ?? 0).getFullYear()
  const years = computed(() => [...new Set(rows.value.map(r => yearOf(r)))].toSorted((a, b) => b - a))
  const shownRows = computed(() => rows.value.filter(r => year.value === 'all' || yearOf(r) === year.value))

  /** a row as the photo shape the shared grid and lightbox work with */
  function asPhoto (r: Row) {
    return ({
      id: r.photo_id, gallery_id: r.gallery_id, path: r.path, thumbnail_path: r.thumbnail_path, taken_at: r.taken_at, review: r.review,
      faces_status: r.faces_status, faces_checked: r.faces_checked, caption: '', width: null, height: null,
    }) as unknown as GalleryPhoto
  }

  const groups = computed(() => {
    const byGallery = new Map<string, { galleryId: string, title: string, date: string | null, published: boolean, photos: GalleryPhoto[] }>()
    for (const r of shownRows.value) {
      const g = byGallery.get(r.gallery_id) ?? { galleryId: r.gallery_id, title: r.gallery_title, date: r.event_starts_at ?? r.taken_at, published: r.gallery_published, photos: [] }
      g.photos.push(asPhoto(r))
      byGallery.set(r.gallery_id, g)
    }
    return [...byGallery.values()].toSorted((a, b) => (b.date ?? '').localeCompare(a.date ?? ''))
  })
  const flat = computed(() => groups.value.flatMap(g => g.photos))
  const shown = flat
  const publishedOf = computed(() => new Map(groups.value.map(g => [g.galleryId, g.published])))
  const stateOf = (p: GalleryPhoto) => publicState(p, publishedOf.value.get(p.gallery_id) ?? false, null, new Map())
  const badges = computed(() => Object.fromEntries(flat.value.map(p => {
    const tone = TONES[stateOf(p).tone]
    return [p.id, { icon: tone.icon, color: tone.color, title: stateOf(p).summary }]
  })))
  const publicCount = computed(() => flat.value.filter(p => stateOf(p).tone === 'public').length)

  function open (photo: GalleryPhoto) {
    index.value = flat.value.findIndex(p => p.id === photo.id)
    lightbox.value = true
  }

  async function more (paths: string[]) {
    urls.value = { ...urls.value, ...await signedUrls('gallery', paths) }
  }

  async function load () {
    const [p, r] = await Promise.all([
      supabase.from('persons').select('first_name, photo_consent, photo_consent_social, photo_consent_print, organization_id').eq('id', id.value).maybeSingle(),
      supabase.rpc('person_photos', { person: id.value }),
    ])
    loading.value = false
    if (r.error) {
      notify.error(describeError(r.error))
      return
    }
    person.value = p.data
    rows.value = (r.data ?? []) as Row[]
    urls.value = { ...urls.value, ...await signedUrls('gallery', rows.value.map(x => x.thumbnail_path)) }
  }

  // what the person agreed to, by use (Website = public galleries)
  const HINTS: Record<Use, string> = {
    website: 'Fotos in veröffentlichten Galerien und auf der Website',
    social: 'Fotos auf Social-Media-Kanälen des Stammes',
    print: 'Fotos in Flyern, Zeitungsartikeln und Broschüren',
  }
  const consentOpen = ref(false)
  const saving = ref(false)
  const draft = reactive<Record<Use, boolean>>({ website: false, social: false, print: false })

  function openConsent () {
    draft.website = person.value!.photo_consent
    draft.social = person.value!.photo_consent_social
    draft.print = person.value!.photo_consent_print
    consentOpen.value = true
  }

  async function saveConsent () {
    const name = person.value!.first_name
    const withdrawn = (Object.keys(USES) as Use[]).filter(u => consentFor(person.value!, u) && !draft[u])
    if (withdrawn.length > 0 && !await confirm({
      title: 'Fotoerlaubnis zurückziehen?',
      text: `Für ${withdrawn.map(u => USES[u].label).join(' und ')} werden Fotos mit ${name} nicht mehr verwendet${withdrawn.includes('website') ? ' (öffentlich gezeigte verschwinden sofort)' : ''}.`,
      action: 'Zurückziehen',
    })) {
      return
    }
    saving.value = true
    const { error } = await supabase.from('persons')
      .update({ photo_consent: draft.website, photo_consent_social: draft.social, photo_consent_print: draft.print })
      .eq('id', id.value)
    saving.value = false
    if (error) {
      notify.error(describeError(error))
      return
    }
    consentOpen.value = false
    notify.success('Fotoerlaubnis gespeichert')
    await load()
  }

  onMounted(load)
</script>
