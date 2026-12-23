<template>
  <v-container max-width="1400">
    <PageTitle :back="{ name: 'gallery', params: { id: galleryId } }" :title="gallery ? `Personen markieren: ${gallery.title}` : 'Personen markieren'">
      <v-chip v-if="photos.length > 0" :color="openCount ? 'warning' : 'success'" variant="tonal">
        {{ openCount ? `${openCount} von ${photos.length} offen` : 'Alle markiert' }}
      </v-chip>

      <v-menu location="bottom end">
        <template #activator="{ props: menu }">
          <v-btn v-bind="menu" aria-label="Tastenkürzel" icon="mdi-keyboard-outline" variant="text" />
        </template>

        <v-card class="pa-4" max-width="320">
          <div class="text-title-small mb-2">Tastenkürzel</div>

          <div v-for="k in SHORTCUTS" :key="k.keys" class="d-flex ga-3 text-body-medium mb-1">
            <kbd>{{ k.keys }}</kbd><span>{{ k.what }}</span>
          </div>
        </v-card>
      </v-menu>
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

    <v-card v-else-if="photos.length === 0" class="pa-6 text-center text-medium-emphasis" variant="flat">In dieser Galerie sind keine Fotos.</v-card>

    <template v-else-if="photo">
      <v-row>
        <v-col cols="12" lg="8" md="7">
          <v-card class="pa-2 pa-sm-3" variant="flat">
            <FaceCanvas
              :marks="marks"
              max-height="68vh"
              :pending="pendingBox"
              :selected="selectedId"
              :src="urls[picturePath(photo)] ?? urls[photo.thumbnail_path] ?? ''"
              @draw="onDraw"
              @select="onSelect"
            />

            <v-alert
              v-if="isVideo(photo)"
              class="mt-2"
              density="compact"
              icon="mdi-video-outline"
              type="info"
              variant="tonal"
            >
              Ein Video: Du markierst auf dem Vorschaubild. Markiere alle, die im Video zu erkennen sind, auch ohne Rahmen.
              <router-link :to="{ name: 'gallery', params: { id: route.params.id }, query: { foto: photo.id } }">Video ansehen</router-link>
            </v-alert>

            <div class="d-flex align-center ga-1 mt-2">
              <v-btn
                aria-label="Voriges Foto"
                :disabled="position === 0"
                icon="mdi-chevron-left"
                variant="text"
                @click="go(-1)"
              />

              <span class="text-body-medium text-medium-emphasis">{{ position + 1 }} / {{ list.length }}</span>

              <v-btn
                aria-label="Nächstes Foto"
                :disabled="position >= list.length - 1"
                icon="mdi-chevron-right"
                variant="text"
                @click="go(1)"
              />

              <v-spacer />
              <span class="text-body-small text-medium-emphasis d-none d-sm-inline">Rahmen um ein Gesicht ziehen, dann die Person wählen</span>
            </div>
          </v-card>
        </v-col>

        <v-col cols="12" lg="4" md="5">
          <!-- the decision, in words -->
          <v-alert
            class="mb-3"
            :color="TONES[state.tone].color"
            density="compact"
            :icon="TONES[state.tone].icon"
            variant="tonal"
          >
            <div class="font-weight-medium">{{ state.summary }}</div>

            <ul v-if="state.reasons.length > 1" class="text-body-small mt-1 pl-4">
              <li v-for="r in state.reasons.slice(1)" :key="r">{{ r }}</li>
            </ul>
          </v-alert>

          <!-- what the photo may be used for, from the consents of everyone on it -->
          <div class="d-flex flex-wrap ga-2 mb-3" data-test="use-states">
            <v-chip
              v-for="u in uses"
              :key="u.use"
              :color="u.ok === true ? 'success' : u.ok === false ? 'error' : undefined"
              :data-test="`use-${u.use}`"
              :prepend-icon="USES[u.use].icon"
              size="small"
              variant="tonal"
            >
              {{ USES[u.use].label }}: {{ u.ok === true ? 'erlaubt' : u.ok === false ? 'nicht erlaubt' : 'offen' }}
              <v-tooltip v-if="u.reason" activator="parent" location="bottom" :text="u.reason" />
            </v-chip>
          </div>

          <v-card class="mb-3" variant="flat">
            <v-card-item :title="`Auf diesem Foto${faces.length > 0 ? ` (${faces.length})` : ''}`" />

            <v-list v-if="faces.length > 0" class="py-0" density="compact">
              <v-list-item
                v-for="f in faces"
                :key="f.id"
                :active="f.id === selectedId"
                color="primary"
                @click="onSelect(f.id)"
              >
                <template #prepend>
                  <PersonAvatar
                    v-if="f.person_id && personById.get(f.person_id)"
                    class="mr-3"
                    :first-name="personById.get(f.person_id)!.first_name"
                    :last-name="personById.get(f.person_id)!.last_name"
                    :photo-path="personById.get(f.person_id)!.photo_path"
                    :size="32"
                  />

                  <v-avatar v-else class="mr-3" color="surface-light" size="32">
                    <v-icon :icon="f.identity === 'unknown' ? 'mdi-account-question' : 'mdi-blur'" size="18" />
                  </v-avatar>
                </template>

                <v-list-item-title>{{ faceName(f) }}</v-list-item-title>

                <v-list-item-subtitle>
                  <v-icon :color="markColor(f) === 'error' ? 'error' : markColor(f) === 'success' ? 'success' : undefined" :icon="faceIcon(f)" size="14" />
                  {{ faceNote(f) }}<span v-if="!f.box"> · ohne Rahmen</span>
                </v-list-item-subtitle>

                <template #append>
                  <v-btn
                    v-if="!f.confirmed"
                    color="success"
                    icon="mdi-check"
                    size="small"
                    title="Vorschlag bestätigen"
                    variant="text"
                    @click.stop="confirmFace(f)"
                  />

                  <v-btn
                    aria-label="Entfernen"
                    icon="mdi-close"
                    size="small"
                    variant="text"
                    @click.stop="removeFace(f)"
                  />
                </template>
              </v-list-item>
            </v-list>

            <v-card-text v-else class="text-medium-emphasis pt-0">Noch niemand markiert.</v-card-text>
          </v-card>

          <!-- who: search, suggestions, unknown -->
          <v-card class="mb-3" variant="flat">
            <v-card-item :subtitle="pickerHint" :title="pickerTitle" />

            <v-card-text class="pt-0">
              <v-autocomplete
                ref="search"
                v-model="picked"
                auto-select-first
                clearable
                :custom-filter="filterPerson"
                hide-details
                item-title="label"
                item-value="id"
                :items="personItems"
                label="Name suchen"
                no-data-text="Niemand gefunden"
                prepend-inner-icon="mdi-magnify"
                @update:model-value="onPick"
              >
                <template #item="{ props: itemProps, item }">
                  <v-list-item v-bind="itemProps" :subtitle="usesText(item)">
                    <template #append>
                      <span class="d-inline-flex align-center ga-1">
                        <v-icon
                          v-for="(use, key) in USES"
                          :key="key"
                          :color="usesOf(item).includes(key) ? 'success' : 'error'"
                          :icon="use.icon"
                          size="16"
                          :title="`${use.label}: ${usesOf(item).includes(key) ? 'erlaubt' : 'keine Erlaubnis'}`"
                        />
                      </span>
                    </template>
                  </v-list-item>
                </template>
              </v-autocomplete>

              <div v-if="suggestions.length > 0" class="mt-3">
                <div class="text-label-medium text-medium-emphasis mb-1">{{ gallery?.event_id ? 'Häufig hier und beim Termin' : 'Häufig in dieser Galerie' }}</div>

                <div class="d-flex flex-wrap ga-1">
                  <v-chip
                    v-for="p in suggestions"
                    :key="p.id"
                    :color="p.photo_consent ? undefined : 'error'"
                    :prepend-icon="p.photo_consent ? 'mdi-account' : 'mdi-camera-off-outline'"
                    size="small"
                    variant="tonal"
                    @click="assign({ personId: p.id })"
                  >
                    {{ p.first_name }} {{ p.last_name.slice(0, 1) }}.
                  </v-chip>
                </div>
              </div>

              <div class="d-flex flex-wrap ga-2 mt-3">
                <v-btn prepend-icon="mdi-account-question-outline" size="small" variant="tonal" @click="assign({ identity: 'unknown' })">
                  Unbekannte Person
                </v-btn>

                <v-btn prepend-icon="mdi-blur" size="small" variant="tonal" @click="assign({ identity: 'unrecognizable' })">
                  Nicht erkennbar
                </v-btn>
              </div>
            </v-card-text>
          </v-card>

          <div class="d-flex flex-wrap ga-2">
            <v-btn
              v-if="!photo.faces_checked"
              block
              color="primary"
              :loading="busy"
              prepend-icon="mdi-check-all"
              size="large"
              @click="finish"
            >
              {{ faces.length === 0 ? 'Keine Personen erkennbar – weiter' : 'Fertig – nächstes Foto' }}
            </v-btn>

            <template v-else>
              <v-btn class="flex-grow-1" color="primary" prepend-icon="mdi-arrow-right" @click="nextOpen">Nächstes offene Foto</v-btn>
              <v-btn prepend-icon="mdi-lock-open-outline" variant="text" @click="reopen">Wieder öffnen</v-btn>
            </template>
          </div>
        </v-col>
      </v-row>

      <!-- all photos: where the open ones are -->
      <v-card class="mt-3" variant="flat">
        <div class="d-flex align-center flex-wrap ga-2 px-3 pt-2">
          <v-chip-group v-model="filter" mandatory selected-class="text-primary">
            <v-chip filter size="small" value="all" variant="outlined">Alle ({{ photos.length }})</v-chip>
            <v-chip filter size="small" value="open" variant="outlined">Offen ({{ openCount }})</v-chip>
            <v-chip filter size="small" value="blocked" variant="outlined">Nicht öffentlich ({{ blockedCount }})</v-chip>
          </v-chip-group>
        </div>

        <div ref="strip" class="strip">
          <button
            v-for="(p, i) in list"
            :key="p.id"
            :aria-label="`Foto ${i + 1}`"
            :class="['strip__item', { 'strip__item--current': p.id === photo.id }]"
            :data-id="p.id"
            type="button"
            @click="show(p.id)"
          >
            <img alt="" loading="lazy" :src="urls[p.thumbnail_path]">
            <span :class="`strip__dot bg-${TONES[toneOf(p)].color}`" :title="TONES[toneOf(p)].label" />
          </button>
        </div>
      </v-card>
    </template>
  </v-container>
</template>

<script lang="ts" setup>
  // Tagging the people on a gallery's photos, photo after photo. Draw a box around a face and say who
  // it is, or tag someone without a box; unknown people block publishing, unrecognizable ones don't.
  // "Fertig" finishes a photo; publishing then follows from everyone's photo consent.
  import type { Box, Mark } from '@/components/gallery/FaceCanvas.vue'
  import type { FaceIdentity, Gallery, GalleryPhoto, PhotoFace, TaggablePerson } from '@/types/db'
  import type { PublicTone, Use } from '@/utils/photoPublic'
  import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
  import { useRoute, useRouter } from 'vue-router'
  import FaceCanvas from '@/components/gallery/FaceCanvas.vue'
  import PersonAvatar from '@/components/members/PersonAvatar.vue'
  import PageTitle from '@/components/PageTitle.vue'
  import { useNotify } from '@/composables/notify'
  import { describeError, supabase } from '@/plugins/supabase'
  import { useOrganizationStore } from '@/stores/organization'
  import { useSessionStore } from '@/stores/session'
  import { withDescendants } from '@/utils/groups'
  import { allowedUses, consentText, personName, publicState, TONES, USES, useStates } from '@/utils/photoPublic'
  import { signedUrls } from '@/utils/storage'
  import { isVideo, picturePath } from '@/utils/videos'

  const SHORTCUTS = [
    { keys: '← →', what: 'voriges / nächstes Foto' },
    { keys: 'Enter', what: 'Foto fertig, weiter zum nächsten offenen' },
    { keys: 'N', what: 'keine Personen erkennbar (ohne Markierung: fertig)' },
    { keys: 'U', what: 'unbekannte Person' },
    { keys: '/', what: 'Namen suchen' },
    { keys: 'Entf', what: 'gewählte Markierung entfernen' },
    { keys: 'Esc', what: 'Auswahl aufheben' },
  ]

  const route = useRoute()
  const router = useRouter()
  const session = useSessionStore()
  const organization = useOrganizationStore()
  const notify = useNotify()

  const galleryId = computed(() => route.params.id as string)
  const gallery = ref<Gallery | null>(null)
  const photos = ref<GalleryPhoto[]>([])
  const allFaces = ref<PhotoFace[]>([])
  const persons = ref<TaggablePerson[]>([])
  const eventPeople = ref<Set<string>>(new Set())
  const urls = ref<Record<string, string>>({})
  const loading = ref(true)
  const busy = ref(false)
  const filter = ref<'all' | 'open' | 'blocked'>('all')
  const currentId = ref<string | null>(null)
  const selectedId = ref<string | null>(null)
  const pendingBox = ref<Box | null>(null)
  const picked = ref<string | null>(null)
  const search = ref<{ focus: () => void } | null>(null)
  const strip = ref<HTMLElement>()

  const personById = computed(() => new Map(persons.value.map(p => [p.id, p])))
  const facesByPhoto = computed(() => {
    const map = new Map<string, PhotoFace[]>()
    for (const f of allFaces.value) {
      map.set(f.photo_id, [...map.get(f.photo_id) ?? [], f])
    }
    return map
  })

  function toneOf (p: GalleryPhoto): PublicTone {
    return publicState(p, !!gallery.value?.published, facesByPhoto.value.get(p.id) ?? [], personById.value).tone
  }

  const openCount = computed(() => photos.value.filter(p => !p.faces_checked).length)
  const blockedCount = computed(() => photos.value.filter(p => p.faces_status === 'unconsented').length)
  const list = computed(() => photos.value.filter(p => filter.value === 'all'
    || (filter.value === 'open' ? !p.faces_checked : p.faces_status === 'unconsented') || p.id === currentId.value))
  const photo = computed(() => photos.value.find(p => p.id === currentId.value) ?? null)
  const position = computed(() => list.value.findIndex(p => p.id === currentId.value))
  const faces = computed(() => photo.value ? facesByPhoto.value.get(photo.value.id) ?? [] : [])
  const selected = computed(() => faces.value.find(f => f.id === selectedId.value) ?? null)
  const state = computed(() => publicState(photo.value!, !!gallery.value?.published, faces.value, personById.value))
  const uses = computed(() => useStates(photo.value!, faces.value, personById.value))

  // boxes on the photo, colored by what they mean for publishing
  function markColor (f: PhotoFace): Mark['color'] {
    if (!f.confirmed) {
      return 'primary'
    }
    if (f.identity === 'unknown') {
      return 'warning'
    }
    if (f.identity === 'unrecognizable') {
      return 'grey'
    }
    return personById.value.get(f.person_id!)?.photo_consent ? 'success' : 'error'
  }
  function faceName (f: PhotoFace) {
    if (f.identity !== 'person') {
      return f.identity === 'unknown' ? 'Unbekannte Person' : 'Nicht erkennbar'
    }
    const p = personById.value.get(f.person_id!)
    return p ? personName(p) : 'Person'
  }
  function faceNote (f: PhotoFace): string {
    if (!f.confirmed) {
      return `Vorschlag${f.confidence ? ` (${Math.round(f.confidence * 100)} %)` : ''}`
    }
    if (f.identity === 'unknown') {
      return 'verhindert die Veröffentlichung'
    }
    if (f.identity === 'unrecognizable') {
      return 'zählt nicht'
    }
    const person = personById.value.get(f.person_id!)
    return person ? consentText(person) : 'keine Fotoerlaubnis'
  }
  const faceIcon = (f: PhotoFace) => ({ success: 'mdi-camera-account', error: 'mdi-camera-off-outline', warning: 'mdi-account-question', grey: 'mdi-blur', primary: 'mdi-robot-outline' })[markColor(f)]
  const marks = computed<Mark[]>(() => faces.value.filter(f => f.box).map(f => ({
    id: f.id, box: f.box!, label: f.person_id ? (personById.value.get(f.person_id)?.first_name ?? '?') : faceName(f), color: markColor(f), dashed: !f.confirmed,
  })))

  // the picker
  const pickerTitle = computed(() => pendingBox.value ? 'Wer ist im Rahmen?' : (selected.value ? 'Markierung ändern' : 'Person hinzufügen'))
  const pickerHint = computed(() => pendingBox.value || selected.value ? undefined : 'ohne Rahmen – oder zuerst einen Rahmen ziehen')
  const personItems = computed(() => persons.value.filter(p => p.status !== 'former' || p.photo_consent).map(p => ({
    id: p.id, label: personName(p), consent: p.photo_consent, uses: allowedUses(p), search: `${p.first_name} ${p.last_name} ${p.nickname ?? ''}`.toLowerCase(),
  })))
  // Vuetify hands the slot either the list item (with `raw`) or the object itself
  const usesOf = (item: { raw?: { uses?: Use[] }, uses?: Use[] }): Use[] => item.raw?.uses ?? item.uses ?? []
  function usesText (item: { raw?: { uses?: Use[] }, uses?: Use[] }) {
    return consentText({
      photo_consent: usesOf(item).includes('website'), photo_consent_social: usesOf(item).includes('social'), photo_consent_print: usesOf(item).includes('print'),
    })
  }
  function filterPerson (_: string, query: string, item?: { raw: { search: string } }) {
    return query.toLowerCase().split(/\s+/).every(part => item?.raw.search.includes(part) ?? false)
  }

  // often in this gallery first, then the event's people; not those already on the photo
  const suggestions = computed(() => {
    const on = new Set(faces.value.map(f => f.person_id))
    const count = new Map<string, number>()
    for (const f of allFaces.value) {
      if (f.person_id && f.identity === 'person') {
        count.set(f.person_id, (count.get(f.person_id) ?? 0) + 1)
      }
    }
    const ids = [...count.entries()].toSorted((a, b) => b[1] - a[1]).map(([id]) => id)
    for (const id of eventPeople.value) {
      if (!count.has(id)) {
        ids.push(id)
      }
    }
    return ids.filter(id => !on.has(id)).map(id => personById.value.get(id)).filter((p): p is TaggablePerson => !!p).slice(0, 16)
  })

  async function load () {
    const id = galleryId.value
    const [g, p, f, t] = await Promise.all([
      supabase.from('galleries').select('*').eq('id', id).maybeSingle(),
      supabase.from('gallery_photos').select('*').eq('gallery_id', id).neq('review', 'blocked').order('taken_at'),
      supabase.from('photo_faces').select('*, gallery_photos!inner(gallery_id)').eq('gallery_photos.gallery_id', id),
      supabase.rpc('taggable_persons', { org: session.org!.id }),
    ])
    loading.value = false
    const error = g.error ?? p.error ?? f.error ?? t.error
    if (error) {
      notify.error(describeError(error))
      return
    }
    gallery.value = g.data as Gallery | null
    photos.value = (p.data ?? []) as GalleryPhoto[]
    allFaces.value = ((f.data ?? []) as (PhotoFace & { gallery_photos: unknown })[]).map(({ gallery_photos: _, ...face }) => face)
    persons.value = (t.data ?? []) as TaggablePerson[]
    urls.value = await signedUrls('gallery', photos.value.map(x => x.thumbnail_path))
    const wanted = route.query.foto as string | undefined
    show(photos.value.find(x => x.id === wanted)?.id ?? photos.value.find(x => !x.faces_checked)?.id ?? photos.value[0]?.id ?? null)
    loadEventPeople()
  }

  /** members of the event's groups and its participants: likely on the photos */
  async function loadEventPeople () {
    const eventId = gallery.value?.event_id
    if (!eventId) {
      return
    }
    const { data: groups } = await supabase.from('event_groups').select('group_id').eq('event_id', eventId)
    const groupIds = withDescendants(organization.tree, (groups ?? []).map(g => g.group_id as string))
    const [members, registered, attended] = await Promise.all([
      groupIds.length > 0 ? supabase.from('group_memberships').select('person_id').in('group_id', groupIds) : Promise.resolve({ data: [] }),
      supabase.from('event_registrations').select('person_id').eq('event_id', eventId).eq('status', 'registered').not('person_id', 'is', null),
      supabase.from('event_attendance').select('person_id').eq('event_id', eventId).eq('attended', true),
    ])
    eventPeople.value = new Set([...attended.data ?? [], ...registered.data ?? [], ...members.data ?? []].map(r => r.person_id as string))
  }

  function show (id: string | null) {
    currentId.value = id
    selectedId.value = null
    pendingBox.value = null
    picked.value = null
    if (!id) {
      return
    }
    router.replace({ query: { ...route.query, foto: id } })
    // the full photo for this one and the next (a video is tagged on its poster frame)
    const i = photos.value.findIndex(p => p.id === id)
    const need = [photos.value[i], photos.value[i + 1]].map(p => p && picturePath(p)).filter((p): p is string => !!p && !urls.value[p])
    if (need.length > 0) {
      signedUrls('gallery', need).then(more => {
        urls.value = { ...urls.value, ...more }
      })
    }
    nextTick(() => strip.value?.querySelector(`[data-id="${CSS.escape(id)}"]`)?.scrollIntoView({ block: 'nearest', inline: 'center', behavior: 'smooth' }))
  }

  function go (step: number) {
    const next = list.value[position.value + step]
    if (next) {
      show(next.id)
    }
  }

  function nextOpen () {
    const order = photos.value
    const start = order.findIndex(p => p.id === currentId.value)
    const next = [...order.slice(start + 1), ...order.slice(0, start)].find(p => !p.faces_checked)
    if (next) {
      show(next.id)
    } else {
      notify.success('Alle Fotos dieser Galerie sind markiert')
    }
  }

  function onDraw (box: Box) {
    // a selected tag without a box gets this one; otherwise ask who it is
    if (selected.value && !selected.value.box) {
      updateFace(selected.value, { box })
      return
    }
    selectedId.value = null
    pendingBox.value = box
    nextTick(() => search.value?.focus())
  }

  function onSelect (id: string | null) {
    selectedId.value = id
    pendingBox.value = null
  }

  /** the photo's derived status, after its tags changed */
  async function refreshPhoto (id: string) {
    const { data } = await supabase.from('gallery_photos').select('faces_status, faces_checked').eq('id', id).single()
    const p = photos.value.find(x => x.id === id)
    if (p && data) {
      Object.assign(p, data)
    }
  }

  async function assign (target: { personId?: string, identity?: FaceIdentity }) {
    const p = photo.value
    if (!p) {
      return
    }
    const identity: FaceIdentity = target.personId ? 'person' : target.identity!
    const fields = { person_id: target.personId ?? null, identity, confirmed: true, source: 'manual' as const }
    const existing = target.personId ? faces.value.find(f => f.person_id === target.personId) : undefined
    if (existing && existing.id !== selected.value?.id) {
      // already tagged: a new box goes to that tag
      if (pendingBox.value && !existing.box) {
        await updateFace(existing, { box: pendingBox.value })
      } else {
        notify.info(`${personById.value.get(target.personId!)?.first_name} ist schon markiert`)
      }
      pendingBox.value = null
      return
    }
    if (selected.value) {
      await updateFace(selected.value, fields)
    } else {
      const { data, error } = await supabase.from('photo_faces').insert({
        organization_id: p.organization_id, photo_id: p.id, box: pendingBox.value, ...fields,
      }).select('*').single()
      if (error) {
        notify.error(describeError(error))
        return
      }
      allFaces.value = [...allFaces.value, data as PhotoFace]
      await refreshPhoto(p.id)
    }
    pendingBox.value = null
    selectedId.value = null
    picked.value = null
  }

  async function updateFace (f: PhotoFace, change: Partial<PhotoFace>) {
    const { error } = await supabase.from('photo_faces').update(change).eq('id', f.id)
    if (error) {
      notify.error(describeError(error))
      return
    }
    Object.assign(f, change)
    allFaces.value = [...allFaces.value]
    await refreshPhoto(f.photo_id)
  }

  const confirmFace = (f: PhotoFace) => updateFace(f, { confirmed: true, source: 'manual' })

  async function removeFace (f: PhotoFace) {
    const { error } = await supabase.from('photo_faces').delete().eq('id', f.id)
    if (error) {
      notify.error(describeError(error))
      return
    }
    allFaces.value = allFaces.value.filter(x => x.id !== f.id)
    selectedId.value = null
    await refreshPhoto(f.photo_id)
  }

  function onPick (id: string | null) {
    if (id) {
      assign({ personId: id })
    }
  }

  async function setChecked (checked: boolean) {
    const p = photo.value!
    busy.value = true
    const { error } = await supabase.rpc('set_faces_checked', { photos: [p.id], checked })
    busy.value = false
    if (error) {
      notify.error(describeError(error))
      return false
    }
    await refreshPhoto(p.id)
    return true
  }

  async function finish () {
    if (pendingBox.value) {
      notify.info('Erst sagen, wer im Rahmen ist (oder Esc)')
      return
    }
    if (await setChecked(true)) {
      nextOpen()
    }
  }

  const reopen = () => setChecked(false)

  function onKey (e: KeyboardEvent) {
    const typing = (e.target as HTMLElement | null)?.closest('input, textarea, [contenteditable]')
    if (e.key === 'Escape') {
      pendingBox.value = null
      selectedId.value = null
      ;(document.activeElement as HTMLElement | null)?.blur()
      return
    }
    if (typing || e.ctrlKey || e.metaKey || e.altKey || !photo.value) {
      return
    }
    const actions: Record<string, () => void> = {
      'ArrowLeft': () => go(-1),
      'ArrowRight': () => go(1),
      'Enter': () => (photo.value!.faces_checked ? nextOpen() : finish()),
      'n': () => faces.value.length === 0 && finish(),
      'u': () => assign({ identity: 'unknown' }),
      '/': () => search.value?.focus(),
      'Delete': () => selected.value && removeFace(selected.value),
      'Backspace': () => selected.value && removeFace(selected.value),
    }
    const action = actions[e.key.length === 1 ? e.key.toLowerCase() : e.key]
    if (action) {
      e.preventDefault()
      action()
    }
  }

  watch(galleryId, load)
  onMounted(() => {
    load()
    window.addEventListener('keydown', onKey)
  })
  onBeforeUnmount(() => window.removeEventListener('keydown', onKey))
</script>

<style scoped>
.strip {
  display: flex;
  gap: 6px;
  overflow-x: auto;
  padding: 8px 12px 12px;
  scrollbar-width: thin;
}

.strip__item {
  position: relative;
  flex: none;
  width: 84px;
  height: 64px;
  padding: 0;
  border: 0;
  border-radius: 6px;
  overflow: hidden;
  background: rgb(var(--v-theme-surface-light));
  cursor: pointer;
  opacity: 0.75;
}

.strip__item img {
  width: 100%;
  height: 100%;
  object-fit: cover;
  display: block;
}

.strip__item--current {
  opacity: 1;
  outline: 3px solid rgb(var(--v-theme-primary));
  outline-offset: -3px;
}

.strip__dot {
  position: absolute;
  right: 4px;
  bottom: 4px;
  width: 12px;
  height: 12px;
  border-radius: 50%;
  border: 2px solid #fff;
}

kbd {
  min-width: 48px;
  padding: 0 6px;
  border-radius: 4px;
  background: rgb(var(--v-theme-surface-light));
  font-family: inherit;
  font-size: 12px;
  text-align: center;
}
</style>
