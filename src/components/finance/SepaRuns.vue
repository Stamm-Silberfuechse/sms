<template>
  <v-card variant="flat">
    <div class="pa-4 d-flex flex-wrap align-center ga-3">
      <FilterChips
        v-model="kind"
        :items="[{ title: 'Alle', value: 'all' }, { title: 'Beiträge', value: 'fees' }, { title: 'Termine', value: 'events' }, { title: 'Frei', value: 'free' }]"
        mandatory
      />

      <v-spacer />

      <FreeDebitDialog v-if="session.can('fees.write')" @done="load" />
    </div>

    <v-data-table
      density="comfortable"
      :headers="headers"
      :items="shown"
      :loading="loading"
      loading-text="Lädt …"
      no-data-text="Noch keine Lastschriften"
      :sort-by="[{ key: 'created_at', order: 'desc' }]"
    >
      <template #[`item.year`]="{ item }">
        <router-link v-if="item.event_id" :to="{ name: 'event', params: { id: item.event_id } }">{{ titles.get(item.event_id) ?? 'Termin' }}</router-link>
        <span v-else-if="item.year">{{ item.year }}</span>
        <span v-else class="text-medium-emphasis">Freie Lastschrift</span>
      </template>

      <template #[`item.created_at`]="{ item }">{{ formatDateTime(item.created_at) }}</template>
      <template #[`item.collection_date`]="{ item }">{{ formatDate(item.collection_date) }}</template>
      <template #[`item.total`]="{ item }">{{ euro(Number(item.total)) }}</template>

      <template #[`item.skipped`]="{ item }">
        <v-tooltip v-if="item.skipped.length > 0" location="top">
          <template #activator="{ props }">
            <v-chip v-bind="props" color="warning" size="small" variant="tonal">{{ item.skipped.length }} übersprungen</v-chip>
          </template>

          <div v-for="(s, n) in item.skipped" :key="n">{{ s.name }} – {{ s.reason }}</div>
        </v-tooltip>

        <span v-else class="text-medium-emphasis">–</span>
      </template>

      <template #[`item.by`]="{ item }">{{ names.get(item.created_by) ?? '–' }}</template>

      <template #[`item.actions`]="{ item }">
        <div class="d-flex justify-end ga-1">
          <v-btn prepend-icon="mdi-download" size="small" variant="text" @click="downloadSepa(session.org!.id, item.id)">XML</v-btn>

          <v-btn
            v-if="session.can('fees.write')"
            prepend-icon="mdi-undo"
            size="small"
            variant="text"
            @click="undo(item)"
          >Zurücknehmen</v-btn>
        </div>
      </template>
    </v-data-table>
  </v-card>
</template>

<script lang="ts" setup>
  // The SEPA files created so far: download again, or take one back when the bank refused it (its fees are open again).
  import { computed, onMounted, ref } from 'vue'
  import FreeDebitDialog from '@/components/finance/FreeDebitDialog.vue'
  import FilterChips from '@/components/ui/FilterChips.vue'
  import { confirm } from '@/composables/confirm'
  import { useNotify } from '@/composables/notify'
  import { describeError, supabase } from '@/plugins/supabase'
  import { useSessionStore } from '@/stores/session'
  import { api, ApiError } from '@/utils/api'
  import { euro } from '@/utils/fees'
  import { downloadSepa } from '@/utils/finance'
  import { formatDate, formatDateTime } from '@/utils/format'

  interface Run {
    id: string
    year: number | null
    event_id: string | null
    collection_date: string
    reference: string
    seq_type: string
    schema: string
    count: number
    total: string
    skipped: Array<{ entry_id?: string, name: string, reason: string }>
    created_at: string
    created_by: string
  }

  const headers = [
    { title: 'Erstellt', key: 'created_at', sortable: true },
    { title: 'Jahr / Termin', key: 'year', sortable: true },
    { title: 'Einzug am', key: 'collection_date', sortable: true },
    { title: 'Verwendungszweck', key: 'reference', sortable: false },
    { title: 'Anzahl', key: 'count', sortable: true },
    { title: 'Summe', key: 'total', sortable: true },
    { title: 'Übersprungen', key: 'skipped', sortable: false },
    { title: 'Von', key: 'by', sortable: false },
    { title: '', key: 'actions', sortable: false, align: 'end' as const },
  ]

  const session = useSessionStore()
  const notify = useNotify()
  const runs = ref<Run[]>([])
  const names = ref(new Map<string, string>())
  const loading = ref(true)
  const kind = ref<'all' | 'fees' | 'events' | 'free'>('all')
  const titles = ref(new Map<string, string>())
  const kindOf = (r: Run) => r.event_id ? 'events' : (r.year ? 'fees' : 'free')
  const shown = computed(() => runs.value.filter(r => kind.value === 'all' || kindOf(r) === kind.value))

  async function load () {
    loading.value = true
    const { data, error } = await supabase.from('sepa_runs')
      .select('id, year, event_id, collection_date, reference, seq_type, schema, count, total, skipped, created_at, created_by')
      .eq('organization_id', session.org!.id)
      .order('created_at', { ascending: false })
    loading.value = false
    if (error) {
      notify.error(describeError(error))
      return
    }
    runs.value = data as Run[]
    const eventIds = [...new Set(runs.value.flatMap(r => r.event_id ? [r.event_id] : []))]
    if (eventIds.length > 0) {
      const res = await supabase.from('events').select('id, title').in('id', eventIds)
      titles.value = new Map((res.data ?? []).map(e => [e.id as string, e.title as string]))
    }
    const ids = [...new Set(runs.value.map(r => r.created_by).filter(Boolean))]
    if (ids.length > 0) {
      const res = await supabase.rpc('account_names', { ids })
      names.value = new Map(((res.data ?? []) as Array<{ id: string, name: string }>).map(n => [n.id, n.name]))
    }
  }

  async function undo (run: Run) {
    if (!(await confirm({
      title: 'Lastschrift zurücknehmen?',
      text: run.year || run.event_id ? `Die ${run.count} Beiträge gelten danach wieder als offen. Nur wenn die Bank die Datei nicht angenommen hat.` : `Die Lastschrift „${run.reference}“ wird gelöscht. Nur wenn die Bank die Datei nicht angenommen hat.`,
      action: 'Zurücknehmen',
    }))) {
      return
    }
    try {
      await api(`/finance/sepa/${run.id}?org=${session.org!.id}`, { method: 'DELETE' })
      notify.success('Zurückgenommen')
      await load()
    } catch (error) {
      notify.error(error instanceof ApiError ? error.message : 'Das hat nicht geklappt.')
    }
  }

  defineExpose({ load })
  onMounted(load)
</script>
