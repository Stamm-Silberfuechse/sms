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

      <template #[`item.state`]="{ item }">
        <v-tooltip v-if="item.cancelled_at" location="top">
          <template #activator="{ props }">
            <v-chip
              v-bind="props"
              color="error"
              data-test="sepa-cancelled"
              size="small"
              variant="tonal"
            >Storniert</v-chip>
          </template>

          {{ formatDateTime(item.cancelled_at) }} von {{ names.get(item.cancelled_by ?? '') ?? '–' }}: {{ item.cancel_note }}
        </v-tooltip>

        <v-chip v-else-if="item.ledger_entry_id" color="success" size="small" variant="tonal">Verbucht</v-chip>
        <span v-else class="text-medium-emphasis">–</span>
      </template>

      <template #[`item.actions`]="{ item }">
        <div class="d-flex justify-end ga-1">
          <v-btn prepend-icon="mdi-download" size="small" variant="text" @click="downloadSepa(session.org!.id, item.id)">XML</v-btn>

          <v-btn
            v-if="session.can('fees.write') && !item.cancelled_at && !item.ledger_entry_id"
            :data-test="fresh(item) ? 'sepa-undo' : 'sepa-cancel'"
            :prepend-icon="fresh(item) ? 'mdi-undo' : 'mdi-cancel'"
            size="small"
            variant="text"
            @click="undo(item)"
          >{{ fresh(item) ? 'Zurücknehmen' : 'Stornieren' }}</v-btn>
        </div>
      </template>
    </v-data-table>

    <v-dialog v-model="cancelling.open" max-width="520">
      <v-card title="Lastschrift stornieren">
        <v-card-text>
          <p class="mb-4">
            Die Lastschrift ist älter als 7 Tage. Sie wird nicht mehr gelöscht, sondern mit Grund als storniert vermerkt (Aufbewahrungspflicht);
            die Beiträge gelten danach wieder als offen.
          </p>

          <v-textarea
            v-model="cancelling.note"
            auto-grow
            counter="500"
            data-test="sepa-cancel-note"
            label="Grund"
            maxlength="500"
            rows="2"
          />
        </v-card-text>

        <v-card-actions>
          <v-spacer />
          <v-btn text="Abbrechen" @click="cancelling.open = false" />

          <v-btn
            color="error"
            data-test="sepa-cancel-confirm"
            :disabled="!cancelling.note.trim()"
            text="Stornieren"
            @click="sendUndo(cancelling.run!, cancelling.note)"
          />
        </v-card-actions>
      </v-card>
    </v-dialog>
  </v-card>
</template>

<script lang="ts" setup>
  // The SEPA files created so far: download again, or take one back when the bank refused it (its fees are open again). Up to 7 days
  // the run is deleted, later it is only marked as cancelled with a reason, and a run booked in the ledger stays (public.sepa_run_undo, #14).
  import { computed, onMounted, reactive, ref } from 'vue'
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
    cancelled_at: string | null
    cancelled_by: string | null
    cancel_note: string
    ledger_entry_id: string | null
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
    { title: 'Stand', key: 'state', sortable: false },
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
      .select('id, year, event_id, collection_date, reference, seq_type, schema, count, total, skipped, created_at, created_by, cancelled_at, cancelled_by, cancel_note, ledger_entry_id')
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
    const ids = [...new Set(runs.value.flatMap(r => [r.created_by, r.cancelled_by]).filter(Boolean))]
    if (ids.length > 0) {
      const res = await supabase.rpc('account_names', { ids })
      names.value = new Map(((res.data ?? []) as Array<{ id: string, name: string }>).map(n => [n.id, n.name]))
    }
  }

  const DAY = 24 * 60 * 60 * 1000
  const fresh = (run: Run) => Date.now() - new Date(run.created_at).getTime() < 7 * DAY
  const cancelling = reactive({ open: false, run: null as Run | null, note: '' })

  async function undo (run: Run) {
    if (!fresh(run)) {
      Object.assign(cancelling, { open: true, run, note: '' })
      return
    }
    if (!(await confirm({
      title: 'Lastschrift zurücknehmen?',
      text: run.year || run.event_id ? `Die ${run.count} Beiträge gelten danach wieder als offen. Nur wenn die Bank die Datei nicht angenommen hat.` : `Die Lastschrift „${run.reference}“ wird gelöscht. Nur wenn die Bank die Datei nicht angenommen hat.`,
      action: 'Zurücknehmen',
    }))) {
      return
    }
    await sendUndo(run, '')
  }

  async function sendUndo (run: Run, note: string) {
    try {
      const res = await api<{ how: 'deleted' | 'cancelled' }>(`/finance/sepa/${run.id}?org=${session.org!.id}&note=${encodeURIComponent(note.trim())}`, { method: 'DELETE' })
      notify.success(res.how === 'cancelled' ? 'Storniert' : 'Zurückgenommen')
      cancelling.open = false
      await load()
    } catch (error) {
      notify.error(error instanceof ApiError ? error.message : 'Das hat nicht geklappt.')
    }
  }

  defineExpose({ load })
  onMounted(load)
</script>
