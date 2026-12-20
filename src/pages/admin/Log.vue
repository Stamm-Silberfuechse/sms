<template>
  <v-container max-width="1400">
    <PageTitle :back="{ name: 'admin' }" title="Protokoll" />

    <v-card variant="flat">
      <div class="filters pa-4">
        <SearchField
          v-model="search"
          block
          placeholder="Suchen (Name, Titel, Wert)"
        />

        <v-autocomplete
          v-model="actor"
          clearable
          hide-details
          item-title="name"
          item-value="id"
          :items="actors"
          label="Wer"
          prepend-inner-icon="mdi-account-outline"
        />

        <v-select
          v-model="actions"
          chips
          clearable
          closable-chips
          hide-details
          :items="ACTION_FILTERS"
          label="Aktion"
          multiple
        />

        <v-select
          v-model="period"
          hide-details
          :items="PERIODS"
          label="Zeitraum"
          prepend-inner-icon="mdi-calendar-range"
        />
      </div>

      <v-chip-group
        v-model="topics"
        class="px-4 pb-2"
        column
        multiple
        selected-class="text-primary"
      >
        <v-chip
          v-for="t in TOPICS"
          :key="t.key"
          filter
          :prepend-icon="t.icon"
          :value="t.key"
          variant="outlined"
        >{{ t.label }}</v-chip>
      </v-chip-group>

      <v-data-table-server
        v-model:expanded="expanded"
        v-model:items-per-page="perPage"
        v-model:page="page"
        density="comfortable"
        :headers="headers"
        item-value="id"
        :items="entries"
        :items-length="total"
        :items-per-page-options="[25, 50, 100, 200]"
        :loading="loading"
        loading-text="Lädt …"
        no-data-text="Keine Einträge"
        show-expand
        @click:row="(_e: unknown, { toggleExpand, internalItem }: any) => toggleExpand(internalItem)"
        @update:options="load"
      >
        <template #[`item.at`]="{ item }">
          <span :title="fmt(item.at, 'EEEE, dd.MM.yyyy HH:mm:ss')">{{ fmt(item.at, 'dd.MM.yy HH:mm') }}</span>
        </template>

        <template #[`item.by_name`]="{ item }">
          <span class="d-inline-flex align-center ga-1">
            <v-icon v-if="item.via !== 'app'" :icon="item.via === 'server' ? 'mdi-server-outline' : 'mdi-cog-outline'" size="16" :title="VIA[item.via]" />
            {{ item.by_name }}
          </span>
        </template>

        <template #[`item.action`]="{ item }">
          <v-chip :color="actionColor(item.action)" size="small" variant="tonal">{{ actionLabel(item.action) }}</v-chip>
        </template>

        <template #[`item.area`]="{ item }">{{ areaLabel(item.area) }}</template>

        <template #[`item.label`]="{ item }">
          <!-- phones: one column with the date, who, the action and the area under the entry -->
          <div v-if="mobile" class="py-2">
            <div class="d-flex align-center ga-2 flex-wrap">
              <v-chip :color="actionColor(item.action)" size="x-small" variant="tonal">{{ actionLabel(item.action) }}</v-chip>
              <span class="text-body-small text-medium-emphasis">{{ areaLabel(item.area) }}</span>
            </div>

            <router-link v-if="entryLink(item)" class="text-primary" :to="entryLink(item)!" @click.stop>{{ item.label || '–' }}</router-link>
            <span v-else>{{ item.label || '–' }}</span>

            <div class="text-body-small text-medium-emphasis">{{ item.by_name }} · {{ fmt(item.at, 'dd.MM.yy HH:mm') }}</div>
          </div>

          <template v-else>
            <router-link v-if="entryLink(item)" class="text-primary" :to="entryLink(item)!" @click.stop>{{ item.label || '–' }}</router-link>
            <span v-else>{{ item.label || '–' }}</span>
            <span v-if="item.action === 'update' && fieldsOf(item)" class="text-medium-emphasis text-body-small ml-1">({{ fieldsOf(item) }})</span>
          </template>
        </template>

        <template #expanded-row="{ columns, item }">
          <tr>
            <td class="py-3" :colspan="columns.length">
              <div v-if="rowsOf(item).length === 0" class="text-medium-emphasis">Keine weiteren Angaben.</div>

              <div v-else class="changes" :class="{ single: item.action !== 'update' }">
                <template v-for="[field, before, after] in rowsOf(item)" :key="field">
                  <span class="text-medium-emphasis">{{ fieldLabel(item.area, field, context) }}</span>
                  <span v-if="item.action === 'update'" class="old">{{ before === undefined ? '' : show(item, field, before) }}</span>
                  <span>{{ show(item, field, item.action === 'delete' ? before : after) }}</span>
                </template>
              </div>

              <div class="text-body-small text-medium-emphasis mt-2">
                {{ VIA[item.via] }}<span v-if="item.row_id"> · Kennung {{ item.row_id }}</span>
              </div>
            </td>
          </tr>
        </template>
      </v-data-table-server>
    </v-card>

    <p class="text-body-small text-medium-emphasis mt-3">
      Einträge bleiben ein Jahr. Geänderte Werte stehen im Protokoll, deshalb sieht es nur die Administration. Gesundheits- und
      Bankdaten stehen nie darin, nur wer sie wann geändert, angesehen oder exportiert hat (Thema „Datenschutz“).
    </p>
  </v-container>
</template>

<script lang="ts" setup>
  import type { LabelContext } from '@/utils/audit'
  import { format, parseISO, subDays } from 'date-fns'
  import { de } from 'date-fns/locale'
  import { computed, onMounted, ref, watch } from 'vue'
  // Every action in the organization: changes of its data (database triggers), actions of sms-api (approvals,
  // roles, sending, cleanup) and sign-ins. For log.read (Administration). Filters and paging run on the server.
  import { useDisplay } from 'vuetify'
  import PageTitle from '@/components/PageTitle.vue'
  import SearchField from '@/components/ui/SearchField.vue'
  import { useNotify } from '@/composables/notify'
  import { describeError, supabase } from '@/plugins/supabase'
  import { useOrganizationStore } from '@/stores/organization'
  import { useSessionStore } from '@/stores/session'
  import { ACTION_FILTERS, actionColor, actionLabel, type ActivityEntry, areaLabel, changeRows, entryLink, TOPICS } from '@/utils/activity'
  import { fieldLabel, formatValue, isLongText, isSealedChange, sealedText } from '@/utils/audit'

  const VIA: Record<ActivityEntry['via'], string> = { app: 'In der App', server: 'Über den Server (sms-api)', system: 'System (Einrichtung, Import)' }
  const PERIODS = [
    { value: 1, title: 'Letzte 24 Stunden' }, { value: 7, title: 'Letzte 7 Tage' }, { value: 30, title: 'Letzte 30 Tage' },
    { value: 365, title: 'Letztes Jahr' },
  ]
  const ALL_HEADERS = [
    { title: 'Wann', key: 'at', sortable: false, width: 130 },
    { title: 'Wer', key: 'by_name', sortable: false },
    { title: 'Aktion', key: 'action', sortable: false },
    { title: 'Bereich', key: 'area', sortable: false },
    { title: 'Was', key: 'label', sortable: false },
  ]
  // on phones one column: the entry with action, area, who and when under it
  const { smAndDown: mobile } = useDisplay()
  const headers = computed(() => mobile.value ? [{ title: 'Eintrag', key: 'label', sortable: false }] : ALL_HEADERS)

  const session = useSessionStore()
  const organization = useOrganizationStore()
  const notify = useNotify()
  const entries = ref<ActivityEntry[]>([])
  const total = ref(0)
  const loading = ref(false)
  const expanded = ref<string[]>([])
  const page = ref(1)
  const perPage = ref(50)
  const search = ref('')
  const actor = ref<string | null>(null)
  const actions = ref<string[]>([])
  const topics = ref<string[]>([])
  const period = ref(30)
  const actors = ref<Array<{ id: string, name: string }>>([])

  const context = computed<LabelContext>(() => ({
    fields: organization.fields,
    groups: organization.groupById,
    calendars: new Map(organization.calendars.map(c => [c.id, c])),
  }))

  const fmt = (iso: string, pattern: string) => format(parseISO(iso), pattern, { locale: de })
  const rowsOf = (e: ActivityEntry) => changeRows(e.changes)
  const fieldsOf = (e: ActivityEntry) => rowsOf(e).map(([f]) => fieldLabel(e.area, f, context.value)).slice(0, 4).join(', ')
  function show (e: ActivityEntry, field: string, value: unknown) {
    if (isSealedChange(value)) {
      return `${sealedText(value)} (verschlüsselt, Wert nicht protokolliert)`
    }
    const text = formatValue(e.area, field, value, context.value)
    return isLongText(text) ? `${text.slice(0, 200)} …` : text
  }

  let seq = 0
  async function load () {
    const mine = ++seq
    loading.value = true
    const areas = topics.value.length > 0 ? TOPICS.filter(t => topics.value.includes(t.key)).flatMap(t => t.areas) : null
    const { data, error } = await supabase.rpc('activity_entries', {
      org: session.org!.id,
      areas,
      actor: actor.value,
      actions: actions.value.length > 0 ? actions.value : null,
      q: search.value?.trim() || null,
      since: subDays(new Date(), period.value).toISOString(),
      lim: perPage.value,
      skip: (page.value - 1) * perPage.value,
    })
    if (mine !== seq) {
      return
    }
    loading.value = false
    if (error) {
      notify.error(describeError(error))
      return
    }
    entries.value = (data ?? []) as ActivityEntry[]
    total.value = entries.value[0]?.total ?? 0
  }

  // a changed filter starts at the first page; typing waits a moment
  let timer: ReturnType<typeof setTimeout> | undefined
  watch([actor, actions, topics, period], () => {
    page.value = 1
    load()
  }, { deep: true })
  watch(search, () => {
    clearTimeout(timer)
    timer = setTimeout(() => {
      page.value = 1
      load()
    }, 400)
  })

  onMounted(async () => {
    const { data } = await supabase.rpc('activity_actors', { org: session.org!.id })
    actors.value = (data ?? []) as typeof actors.value
  })
</script>

<style scoped>
.filters {
  display: grid;
  grid-template-columns: minmax(0, 1.4fr) minmax(0, 1fr) minmax(0, 1fr) minmax(0, 0.9fr);
  gap: 12px;
}

@media (max-width: 959px) {
  .filters {
    grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
  }
}

@media (max-width: 599px) {
  .filters {
    grid-template-columns: minmax(0, 1fr);
  }
}

.changes {
  display: grid;
  grid-template-columns: max-content minmax(0, 1fr) minmax(0, 1fr);
  gap: 4px 16px;
  overflow-wrap: anywhere;
}

.changes.single {
  grid-template-columns: max-content minmax(0, 1fr);
}

.old {
  text-decoration: line-through;
  color: rgba(var(--v-theme-on-surface), var(--v-medium-emphasis-opacity));
}
</style>
