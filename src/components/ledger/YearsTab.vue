<template>
  <v-card variant="flat">
    <v-card-text class="text-body-medium">
      Ein abgeschlossenes Jahr ist gesperrt: Es lassen sich keine Buchungen mehr anlegen oder buchen. Korrekturen gehen nur per Storno, das im offenen Jahr gebucht wird.
      Zum Abschließen dürfen keine Entwürfe und keine Buchungen mehr auf Freigabe warten.
    </v-card-text>

    <v-data-table
      density="comfortable"
      :headers="headers"
      :items="rows"
      :loading="loading"
      loading-text="Lädt …"
      no-data-text="Noch keine Buchungen"
      :sort-by="[{ key: 'year', order: 'desc' }]"
    >
      <template #[`item.status`]="{ item }">
        <v-chip :color="item.closed ? 'success' : undefined" size="small" variant="tonal">
          {{ item.closed ? `Abgeschlossen am ${formatDate(item.closed_at)}` : 'Offen' }}
        </v-chip>

        <div v-if="item.note" class="text-body-small text-medium-emphasis">{{ item.note }}</div>
        <div v-if="item.reopened" class="text-body-small text-medium-emphasis">Zuletzt wieder geöffnet: {{ item.reopen_note }}</div>
      </template>

      <template #[`item.open`]="{ item }">
        <span :class="item.open > 0 ? 'text-warning' : 'text-medium-emphasis'">{{ item.open }}</span>
      </template>

      <template #[`item.actions`]="{ item }">
        <v-btn
          v-if="!item.closed && canWrite"
          data-test="close-year"
          prepend-icon="mdi-lock-outline"
          size="small"
          variant="text"
          @click="ask('close', item.year)"
        >Abschließen</v-btn>

        <v-btn
          v-else-if="item.closed && canApprove"
          data-test="reopen-year"
          prepend-icon="mdi-lock-open-variant-outline"
          size="small"
          variant="text"
          @click="ask('reopen', item.year)"
        >Wieder öffnen</v-btn>
      </template>
    </v-data-table>

    <FormDialog
      v-model="dialog"
      :max-width="480"
      :on-submit="submit"
      :submit-text="mode === 'close' ? 'Abschließen' : 'Wieder öffnen'"
      :title="mode === 'close' ? `Vereinsjahr ${year} abschließen` : `Vereinsjahr ${year} wieder öffnen`"
    >
      <p class="text-body-medium mb-3">
        {{ mode === 'close' ? 'Danach sind die Buchungen des Jahres gesperrt.' : 'Danach lassen sich wieder Buchungen in diesem Jahr anlegen. Das wird protokolliert.' }}
      </p>

      <v-text-field
        v-model="note"
        data-test="year-note"
        :label="mode === 'close' ? 'Notiz (optional), z. B. Kassenprüfung am …' : 'Grund'"
        :rules="mode === 'reopen' ? [(v: string) => !!v?.trim() || 'Bitte einen Grund angeben'] : []"
      />
    </FormDialog>
  </v-card>
</template>

<script lang="ts" setup>
  import type { LedgerYear } from '@/types/db'
  // Closing a year of the cash book (ledger_years): one row per year with bookings; the treasurer closes, the Stammesführung can reopen.
  import { computed, onMounted, ref } from 'vue'
  import FormDialog from '@/components/FormDialog.vue'
  import { useNotify } from '@/composables/notify'
  import { describeError, supabase } from '@/plugins/supabase'
  import { useSessionStore } from '@/stores/session'
  import { formatDate } from '@/utils/format'

  interface Row { year: number, closed: boolean, closed_at: string, note: string, reopened: boolean, reopen_note: string, count: number, open: number }

  const session = useSessionStore()
  const notify = useNotify()
  const canWrite = computed(() => session.can('ledger.write'))
  const canApprove = computed(() => session.can('ledger.approve'))
  const headers = [
    { title: 'Jahr', key: 'year' },
    { title: 'Buchungen', key: 'count', align: 'end' as const },
    { title: 'Entwürfe / wartend', key: 'open', align: 'end' as const },
    { title: 'Status', key: 'status', sortable: false },
    { title: '', key: 'actions', sortable: false, align: 'end' as const },
  ]
  const rows = ref<Row[]>([])
  const loading = ref(true)
  const dialog = ref(false)
  const mode = ref<'close' | 'reopen'>('close')
  const year = ref(0)
  const note = ref('')

  async function load () {
    const org = session.org!.id
    const [e, y] = await Promise.all([
      supabase.from('ledger_entries').select('entry_date, status').eq('organization_id', org).limit(20_000),
      supabase.from('ledger_years').select('*').eq('organization_id', org),
    ])
    const closed = new Map(((y.data ?? []) as LedgerYear[]).map(r => [r.year, r]))
    const years = new Map<number, { count: number, open: number }>()
    for (const r of (e.data ?? []) as Array<{ entry_date: string, status: string }>) {
      const key = Number(r.entry_date.slice(0, 4))
      const cur = years.get(key) ?? { count: 0, open: 0 }
      cur.count++
      if (r.status === 'draft' || r.status === 'pending') {
        cur.open++
      }
      years.set(key, cur)
    }
    for (const k of closed.keys()) {
      years.set(k, years.get(k) ?? { count: 0, open: 0 })
    }
    rows.value = [...years].map(([k, v]) => {
      const c = closed.get(k)
      return { year: k, ...v, closed: !!c && !c.reopened_at, closed_at: c?.closed_at ?? '', note: c?.note ?? '', reopened: !!c?.reopened_at, reopen_note: c?.reopen_note ?? '' }
    })
    loading.value = false
  }
  onMounted(load)

  function ask (m: 'close' | 'reopen', y: number) {
    mode.value = m
    year.value = y
    note.value = ''
    dialog.value = true
  }

  async function submit () {
    const org = session.org!.id
    const { error } = mode.value === 'close'
      ? await supabase.rpc('close_ledger_year', { org, y: year.value, note: note.value })
      : await supabase.rpc('reopen_ledger_year', { org, y: year.value, reason: note.value })
    if (error) {
      notify.error(describeError(error))
      return false
    }
    notify.success(mode.value === 'close' ? 'Jahr abgeschlossen' : 'Jahr wieder geöffnet')
    await load()
    return true
  }
</script>
