<template>
  <v-container max-width="1400">
    <PageTitle title="Chronik & Fotos" />

    <v-card class="mb-4" variant="flat">
      <v-card-text class="text-center">
        <div class="d-flex align-center justify-center ga-2">
          <v-btn
            aria-label="Vorheriges Jahr"
            :disabled="previous === null"
            icon="mdi-chevron-left"
            variant="text"
            @click="go(previous)"
          />

          <v-menu>
            <template #activator="{ props: activator }">
              <v-btn
                v-bind="activator"
                append-icon="mdi-menu-down"
                class="text-display-small font-Quicksand"
                variant="text"
              >
                {{ year ?? '–' }}
              </v-btn>
            </template>

            <v-list density="compact" max-height="360">
              <v-list-item
                v-for="y in years"
                :key="y.year"
                :active="y.year === year"
                :subtitle="`${y.entries} ${y.entries === 1 ? 'Eintrag' : 'Einträge'}`"
                :title="String(y.year)"
                @click="go(y.year)"
              />
            </v-list>
          </v-menu>

          <v-btn
            aria-label="Nächstes Jahr"
            :disabled="next === null"
            icon="mdi-chevron-right"
            variant="text"
            @click="go(next)"
          />
        </div>

        <div v-if="motto || canEditMotto" class="text-title-medium text-medium-emphasis">
          <span v-if="motto">„{{ motto }}“</span>

          <FormDialog
            v-if="canEditMotto && year"
            v-model="mottoOpen"
            max-width="420"
            :on-submit="saveMotto"
            :title="`Motto ${year}`"
            @open="mottoDraft = motto"
          >
            <template #activator="{ props: activator }">
              <v-btn
                v-bind="activator"
                :aria-label="motto ? 'Motto ändern' : 'Motto eintragen'"
                :icon="motto ? 'mdi-pencil-outline' : undefined"
                :prepend-icon="motto ? undefined : 'mdi-plus'"
                :size="motto ? 'small' : undefined"
                variant="text"
              >
                {{ motto ? '' : 'Motto eintragen' }}
              </v-btn>
            </template>

            <v-text-field v-model="mottoDraft" label="Motto des Jahres" />
          </FormDialog>
        </div>
      </v-card-text>
    </v-card>

    <!-- search, filters and the entries in one card, as in the Protokoll (#105) -->
    <v-card data-test="list-card" variant="flat">
      <div class="d-flex flex-wrap align-center ga-2 pa-4">
        <SearchField
          v-model="filter.search"
        />

        <v-switch
          v-model="filter.onlyPhotos"
          density="compact"
          hide-details
          label="Nur mit Fotos"
        />

        <v-switch
          v-model="filter.onlyReports"
          density="compact"
          hide-details
          label="Mit Bericht"
        />

        <v-spacer />

        <v-btn
          :prepend-icon="filter.newestFirst ? 'mdi-sort-calendar-descending' : 'mdi-sort-calendar-ascending'"
          variant="text"
          @click="filter.newestFirst = !filter.newestFirst"
        >
          {{ filter.newestFirst ? 'Neueste zuerst' : 'Älteste zuerst' }}
        </v-btn>

        <v-btn-toggle v-model="view" density="comfortable" mandatory variant="outlined">
          <v-btn aria-label="Liste" icon="mdi-format-list-bulleted" value="list" />
          <v-btn aria-label="Kacheln" icon="mdi-view-grid-outline" value="tiles" />
        </v-btn-toggle>
      </div>

      <v-chip-group
        v-if="groupOptions.length > 0"
        v-model="selectedGroups"
        class="px-4 pb-2"
        color="primary"
        multiple
      >
        <v-chip
          v-for="g in groupOptions"
          :key="g.id"
          filter
          :value="g.id"
          variant="tonal"
        >
          {{ g.name }}
        </v-chip>
      </v-chip-group>

      <v-progress-linear v-if="loading" color="primary" indeterminate />

      <EmptyState
        v-else-if="shown.length === 0"
        icon="mdi-book-open-page-variant-outline"
        :text="entries.length === 0 ? `Für ${year ?? 'dieses Jahr'} ist noch nichts eingetragen.` : 'Keine Einträge mit diesen Filtern.'"
      />

      <v-list v-else-if="view === 'list'" lines="two">
        <template v-for="m in months" :key="m.month">
          <v-list-subheader class="text-capitalize">{{ m.month }}</v-list-subheader>

          <v-list-item
            v-for="e in m.entries"
            :key="e.event_id"
            data-test="chronik-entry"
            :to="target(e)"
          >
            <template #prepend>
              <v-avatar
                class="mr-3"
                color="surface-light"
                rounded="lg"
                size="56"
              >
                <v-img v-if="e.cover_path && urls[e.cover_path]" cover :src="urls[e.cover_path]" />
                <v-icon v-else color="medium-emphasis" icon="mdi-image-outline" />
              </v-avatar>
            </template>

            <v-list-item-title>{{ e.title }}</v-list-item-title>

            <v-list-item-subtitle class="text-primary">{{ formatRange(e) }}{{ e.location ? ` · ${e.location}` : '' }}</v-list-item-subtitle>

            <template #append>
              <div class="d-flex align-center ga-3 text-medium-emphasis">
                <v-icon v-if="e.has_report" icon="mdi-text-box-outline" title="Mit Fahrtenbericht" />
                <v-icon v-if="reviewer && e.published" icon="mdi-earth" title="Veröffentlicht" />

                <span v-if="e.photo_count > 0" class="d-flex align-center ga-1">
                  <v-icon icon="mdi-camera" />{{ e.photo_count }}
                </span>
              </div>
            </template>
          </v-list-item>
        </template>
      </v-list>

      <v-row v-else class="px-4 pb-4">
        <v-col
          v-for="e in shown"
          :key="e.event_id"
          cols="12"
          lg="3"
          md="4"
          sm="6"
        >
          <v-card
            border
            class="h-100"
            data-test="chronik-entry"
            hover
            :to="target(e)"
            variant="flat"
          >
            <v-img v-if="e.cover_path && urls[e.cover_path]" cover height="180" :src="urls[e.cover_path]" />

            <div v-else class="d-flex align-center justify-center bg-surface-light" style="height: 180px;">
              <v-icon color="medium-emphasis" icon="mdi-image-outline" size="48" />
            </div>

            <v-card-item>
              <v-card-title>{{ e.title }}</v-card-title>

              <v-card-subtitle>
                {{ formatRange(e) }}<span v-if="e.photo_count > 0"> · {{ e.photo_count }} {{ e.photo_count === 1 ? 'Foto' : 'Fotos' }}</span>
              </v-card-subtitle>
            </v-card-item>
          </v-card>
        </v-col>
      </v-row>
    </v-card>
  </v-container>
</template>

<script lang="ts" setup>
  import { computed, onMounted, reactive, ref, watch } from 'vue'
  import { useRoute, useRouter } from 'vue-router'
  import FormDialog from '@/components/FormDialog.vue'
  import PageTitle from '@/components/PageTitle.vue'
  // The Chronik: the organization's history year by year (events with their photos and reports), like the
  // website's "Chronik & Fotos". Which events appear is decided per calendar and per event (in_chronik).
  import EmptyState from '@/components/ui/EmptyState.vue'
  import SearchField from '@/components/ui/SearchField.vue'
  import { useNotify } from '@/composables/notify'
  import { describeError, supabase } from '@/plugins/supabase'
  import { useOrganizationStore } from '@/stores/organization'
  import { useSessionStore } from '@/stores/session'
  import { type ChronikEntry, filterEntries, groupByMonth, neighbourYears } from '@/utils/chronik'
  import { formatRange } from '@/utils/events'
  import { withDescendants } from '@/utils/groups'
  import { signedUrls } from '@/utils/storage'

  const session = useSessionStore()
  const organization = useOrganizationStore()
  const notify = useNotify()
  const route = useRoute()
  const router = useRouter()

  const years = ref<Array<{ year: number, entries: number, motto: string }>>([])
  const year = ref<number | null>(null)
  const entries = ref<ChronikEntry[]>([])
  const urls = ref<Record<string, string>>({})
  const loading = ref(true)
  const reviewer = computed(() => session.can('galleries.write'))
  const canEditMotto = reviewer

  const filter = reactive({ search: '', onlyPhotos: false, onlyReports: false, newestFirst: false })
  const selectedGroups = ref<string[]>([])
  const storedView = (() => {
    try {
      return localStorage.getItem('sms-chronik-view')
    } catch {
      return null
    }
  })()
  const view = ref<'list' | 'tiles'>(storedView === 'tiles' ? 'tiles' : 'list')
  watch(view, v => {
    try {
      localStorage.setItem('sms-chronik-view', v)
    } catch {
      // not remembered
    }
  })

  const mottoOpen = ref(false)
  const mottoDraft = ref('')
  const motto = computed(() => years.value.find(y => y.year === year.value)?.motto ?? '')
  const [previous, next] = [
    computed(() => neighbourYears(years.value.map(y => y.year), year.value ?? 0)[0]),
    computed(() => neighbourYears(years.value.map(y => y.year), year.value ?? 0)[1]),
  ]

  const groupOptions = computed(() => [...new Set(entries.value.flatMap(e => e.groups))]
    .map(id => ({ id, name: organization.groupById.get(id)?.name ?? '' }))
    .filter(g => g.name)
    .toSorted((a, b) => a.name.localeCompare(b.name)))
  const shown = computed(() => filterEntries(entries.value, {
    ...filter,
    search: filter.search ?? '',
    groups: selectedGroups.value.length > 0 ? withDescendants(organization.tree, selectedGroups.value) : [],
  }))
  const months = computed(() => groupByMonth(shown.value))

  function target (e: ChronikEntry) {
    return e.gallery_id
      ? { name: 'gallery', params: { id: e.gallery_id } }
      : { name: 'event', params: { id: e.event_id } }
  }

  function go (y: number | null) {
    if (y !== null) {
      router.push({ name: 'galleries', query: { jahr: y } })
    }
  }

  async function loadYears () {
    const { data, error } = await supabase.rpc('chronik_years', { org: session.org!.id })
    if (error) {
      notify.error(describeError(error))
      return
    }
    years.value = (data ?? []) as typeof years.value
  }

  async function loadYear () {
    const wanted = Number(route.query.jahr)
    year.value = years.value.some(y => y.year === wanted) ? wanted : (years.value[0]?.year ?? null)
    selectedGroups.value = []
    if (year.value === null) {
      entries.value = []
      loading.value = false
      return
    }
    loading.value = true
    const { data, error } = await supabase.rpc('chronik', { org: session.org!.id, year: year.value })
    loading.value = false
    if (error) {
      notify.error(describeError(error))
      return
    }
    entries.value = (data ?? []) as ChronikEntry[]
    urls.value = await signedUrls('gallery', entries.value.flatMap(e => e.cover_path ? [e.cover_path] : []))
  }

  async function saveMotto () {
    const { error } = await supabase.from('chronik_mottos')
      .upsert({ organization_id: session.org!.id, year: year.value!, motto: mottoDraft.value.trim() })
    if (error) {
      notify.error(describeError(error))
      return false
    }
    await loadYears()
    return true
  }

  watch(() => route.query.jahr, loadYear)
  onMounted(async () => {
    await loadYears()
    await loadYear()
  })
</script>
