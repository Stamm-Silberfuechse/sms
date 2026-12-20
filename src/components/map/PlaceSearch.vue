<template>
  <v-combobox
    v-model:search="search"
    :custom-filter="() => true"
    :hide-no-data="search.trim().length < 3 || loading"
    :hint="hint"
    item-title="label"
    :items="places"
    :label="label"
    :loading="loading"
    :model-value="text"
    no-data-text="Nichts gefunden – du kannst den Ort trotzdem so eintragen."
    persistent-hint
    :prepend-inner-icon="point ? 'mdi-map-marker-check-outline' : 'mdi-map-marker-outline'"
    return-object
    @update:model-value="pick"
  >
    <template #item="{ props: item, item: place }">
      <v-list-item v-bind="item" prepend-icon="mdi-map-marker-outline" :subtitle="subtitleOf(place)" :title="titleOf(place)" />
    </template>
  </v-combobox>
</template>

<script lang="ts" setup>
  // A place or address with suggestions from OpenStreetMap. Free text works too (e.g. "Pfadiheim");
  // picking a suggestion also sets the coordinates, typing something else drops them.
  import type { Place, Point } from '@/utils/geo'
  import { computed, ref, watch } from 'vue'
  import { useSessionStore } from '@/stores/session'
  import { ApiError } from '@/utils/api'
  import { searchPlaces } from '@/utils/geo'

  withDefaults(defineProps<{ label?: string }>(), { label: 'Ort' })
  const text = defineModel<string>({ default: '' })
  const point = defineModel<Point | null>('point', { default: null })
  const emit = defineEmits<{ place: [place: Place] }>()

  const session = useSessionStore()
  const search = ref(text.value)
  const places = ref<Place[]>([])
  const loading = ref(false)
  const failed = ref('')
  let timer = 0
  let latest = 0
  // the label of the suggestion just picked: no new search for it
  let picked = ''

  const hint = computed(() => failed.value || (point.value ? 'Auf der Karte gefunden' : 'Tippen für Vorschläge von OpenStreetMap'))

  const titleOf = (p: Place) => p.name || p.street || p.city || p.label
  const subtitleOf = (p: Place) => p.label.replace(titleOf(p), '').replace(/^,\s*/, '')

  function pick (value: string | Place | null) {
    if (value && typeof value === 'object') {
      picked = value.label
      text.value = value.label
      point.value = { lat: value.lat, lon: value.lon }
      emit('place', value)
      return
    }
    const typed = (value ?? '').trim()
    if (typed !== text.value) {
      text.value = typed
      point.value = null
      picked = ''
    }
  }

  watch(search, q => {
    clearTimeout(timer)
    const query = (q ?? '').trim()
    if (query.length < 3 || query === picked) {
      places.value = []
      return
    }
    timer = window.setTimeout(async () => {
      const ticket = ++latest
      loading.value = true
      try {
        const found = await searchPlaces(query, point.value ?? session.org?.settings.home ?? null)
        if (ticket === latest) {
          places.value = found
          failed.value = ''
        }
      } catch (error) {
        failed.value = error instanceof ApiError ? error.message : 'Die Suche hat nicht geklappt.'
      } finally {
        if (ticket === latest) {
          loading.value = false
        }
      }
    }, 350)
  })

  // the field keeps its text when the model changes from outside (dialog opened again)
  watch(text, t => {
    if (t.trim() !== (search.value ?? '').trim()) {
      search.value = t
    }
  })
</script>
