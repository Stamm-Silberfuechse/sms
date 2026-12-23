<template>
  <div>
    <v-card v-if="canWrite && runs.length > 0" class="mb-4" data-test="sepa-runs" variant="flat">
      <v-card-item subtitle="Wenn das Geld auf dem Konto ist, hier als eine Einnahme buchen: die Forderungen der Lastschrift gelten dann als bezahlt." title="Lastschriften noch nicht verbucht" />

      <v-list density="compact">
        <v-list-item
          v-for="r in runs"
          :key="r.id"
          :subtitle="`${r.count} Einzüge · ${formatDate(r.collection_date)}`"
          :title="`${r.reference} · ${formatEuro(Number(r.total))}`"
        >
          <template #append>
            <v-btn
              data-test="book-run"
              size="small"
              variant="tonal"
              @click="startRun(r)"
            >Verbuchen</v-btn>
          </template>
        </v-list-item>
      </v-list>
    </v-card>

    <v-card variant="flat">
      <div class="pa-4 d-flex flex-wrap align-center ga-3">
        <SearchField v-model="search" placeholder="Name suchen" />

        <v-select
          v-model="year"
          class="year-select"
          density="compact"
          hide-details
          :items="years"
          label="Jahr"
        />

        <FilterChips
          v-model="filter"
          :items="[{ title: 'Offen', value: 'open' }, { title: 'Bezahlt', value: 'paid' }, { title: 'Alle', value: 'all' }]"
          mandatory
        />

        <v-spacer />
        <div class="text-body-medium" data-test="dues-sums">{{ openCount }} offen · {{ formatCents(openSum) }}</div>
      </div>

      <v-data-table
        density="comfortable"
        :headers="headers"
        :items="shown"
        :loading="loading"
        loading-text="Lädt …"
        no-data-text="Keine Forderungen"
      >
        <template #[`item.amount_cents`]="{ item }">{{ formatCents(item.amount_cents) }}</template>

        <template #[`item.status`]="{ item }">
          <v-chip :color="item.paid ? 'success' : 'warning'" size="small" variant="tonal">
            {{ item.paid ? `bezahlt${item.paid_on ? ' ' + formatDate(item.paid_on) : ''}${item.method ? ' · ' + METHOD_LABEL[item.method] : ''}` : 'offen' }}
          </v-chip>

          <v-icon
            v-if="item.entry_id"
            class="ml-1"
            icon="mdi-link-variant"
            size="small"
            title="Mit einer Buchung verknüpft"
          />
        </template>

        <template #[`item.actions`]="{ item }">
          <v-btn
            v-if="canWrite && !item.paid"
            data-test="assign-payment"
            size="small"
            variant="text"
            @click="startAssign(item)"
          >Zahlung zuordnen</v-btn>

          <v-btn
            v-else-if="canWrite && item.entry_id"
            size="small"
            variant="text"
            @click="unassign(item)"
          >Zuordnung lösen</v-btn>
        </template>
      </v-data-table>
    </v-card>

    <FormDialog
      v-model="assigning"
      :max-width="620"
      :on-submit="assign"
      submit-text="Zuordnen"
      title="Zahlung zuordnen"
    >
      <p class="mb-3">{{ current?.person_name }} · {{ current?.label }} · <strong>{{ current ? formatCents(current.amount_cents) : '' }}</strong></p>

      <v-select
        v-model="pickedEntry"
        data-test="pick-entry"
        hint="Gebuchte Einnahmen, deren Betrag noch reicht. Eine Sammelüberweisung kann mehrere Forderungen bezahlen."
        item-title="title"
        item-value="id"
        :items="candidates.map(c => ({ id: c.id, title: `${formatDate(c.entry_date)} · ${c.text} · ${formatCents(c.amount_cents)}${c.left !== c.amount_cents ? ` (${formatCents(c.left)} übrig)` : ''}` }))"
        label="Einnahme"
        no-data-text="Keine passende Einnahme gebucht"
        persistent-hint
        :rules="[(v: string) => !!v || 'Bitte eine Buchung wählen']"
      />
    </FormDialog>

    <FormDialog
      v-model="booking"
      :max-width="520"
      :on-submit="bookRun"
      submit-text="Verbuchen"
      title="Lastschrift verbuchen"
    >
      <p class="mb-3">{{ run?.reference }} · <strong>{{ run ? formatEuro(Number(run.total)) : '' }}</strong></p>

      <div class="form-grid">
        <v-select
          v-model="runDraft.account_id"
          item-title="name"
          item-value="id"
          :items="accounts"
          label="Konto"
          :rules="[(v: string) => !!v || 'Bitte ein Konto wählen']"
        />

        <v-select
          v-model="runDraft.category_id"
          item-title="name"
          item-value="id"
          :items="categories"
          label="Kategorie"
          :rules="[(v: string) => !!v || 'Bitte eine Kategorie wählen']"
        />

        <v-date-input v-model="runDraft.date" class="full" label="Datum der Gutschrift" />
      </div>
    </FormDialog>
  </div>
</template>

<script lang="ts" setup>
  import type { LedgerAccount, LedgerCategory } from '@/types/db'
  // Beiträge und Teilnahmegebühren: who still owes what (from the fees and the registrations), payments tied to bookings, direct debits booked.
  import { computed, onMounted, reactive, ref, watch } from 'vue'
  import FormDialog from '@/components/FormDialog.vue'
  import FilterChips from '@/components/ui/FilterChips.vue'
  import SearchField from '@/components/ui/SearchField.vue'
  import { useNotify } from '@/composables/notify'
  import { describeError, supabase } from '@/plugins/supabase'
  import { useSessionStore } from '@/stores/session'
  import { dateToIso, formatDate, formatEuro, isoToDate } from '@/utils/format'
  import { assignedByEntry, candidateEntries, type Due, type IncomeEntry, METHOD_LABEL } from '@/utils/ledgerDues'
  import { formatCents } from '@/utils/money'

  interface Run { id: string, reference: string, total: number | string, count: number, collection_date: string, account_id: string | null }

  const session = useSessionStore()
  const notify = useNotify()
  const canWrite = computed(() => session.can('ledger.write') && session.can('fees.write'))
  const now = new Date().getFullYear()
  const year = ref(now)
  const years = computed(() => Array.from({ length: 6 }, (_, i) => now + 1 - i))
  const filter = ref('open')
  const headers = [
    { title: 'Name', key: 'person_name' },
    { title: 'Forderung', key: 'label' },
    { title: 'Betrag', key: 'amount_cents', align: 'end' as const },
    { title: 'Status', key: 'status', sortable: false },
    { title: '', key: 'actions', sortable: false, align: 'end' as const },
  ]
  const dues = ref<Due[]>([])
  const allDues = ref<Due[]>([])
  const runs = ref<Run[]>([])
  const incomes = ref<IncomeEntry[]>([])
  const accounts = ref<LedgerAccount[]>([])
  const categories = ref<LedgerCategory[]>([])
  const loading = ref(true)
  const search = ref<string | null>('')
  const shown = computed(() => dues.value.filter(d => (filter.value === 'all' || (filter.value === 'paid') === d.paid)
    && (!search.value?.trim() || `${d.person_name} ${d.label}`.toLowerCase().includes(search.value.trim().toLowerCase()))))
  const openList = computed(() => dues.value.filter(d => !d.paid))
  const openCount = computed(() => openList.value.length)
  const openSum = computed(() => openList.value.reduce((n, d) => n + d.amount_cents, 0))

  const toDues = (data: unknown) => ((data ?? []) as Due[]).map(d => ({ ...d, amount_cents: Number(d.amount_cents) }))

  async function load () {
    loading.value = true
    const org = session.org!.id
    const [d, all, r, e, a, c] = await Promise.all([
      supabase.rpc('ledger_dues', { org, y: year.value }),
      supabase.rpc('ledger_dues', { org }),
      supabase.from('sepa_runs').select('id, reference, total, count, collection_date, account_id').eq('organization_id', org).is('ledger_entry_id', null).is('cancelled_at', null).order('collection_date', { ascending: false }),
      supabase.from('ledger_entries').select('id, text, amount_cents, entry_date').eq('organization_id', org).eq('status', 'booked').eq('direction', 'in').eq('kind', 'entry').order('entry_date', { ascending: false }).limit(500),
      supabase.from('ledger_accounts').select('*').eq('organization_id', org).eq('active', true).order('name'),
      supabase.from('ledger_categories').select('*').eq('organization_id', org).eq('active', true).order('name'),
    ])
    dues.value = toDues(d.data)
    allDues.value = toDues(all.data)
    runs.value = (r.data ?? []) as Run[]
    incomes.value = ((e.data ?? []) as IncomeEntry[]).map(x => ({ ...x, amount_cents: Number(x.amount_cents) }))
    accounts.value = (a.data ?? []) as LedgerAccount[]
    categories.value = (c.data ?? []) as LedgerCategory[]
    loading.value = false
  }
  onMounted(load)
  watch(year, load)

  // assigning a payment
  const assigning = ref(false)
  const current = ref<Due | null>(null)
  const pickedEntry = ref('')
  const candidates = computed(() => (current.value ? candidateEntries(incomes.value, current.value, assignedByEntry(allDues.value)) : []))

  function startAssign (d: Due) {
    current.value = d
    pickedEntry.value = candidates.value[0]?.id ?? ''
    assigning.value = true
  }

  async function assign () {
    const { error } = await supabase.rpc('assign_ledger_payment', { kind: current.value!.kind, ref: current.value!.ref_id, entry: pickedEntry.value })
    if (error) {
      notify.error(describeError(error))
      return false
    }
    notify.success('Zugeordnet')
    await load()
    return true
  }

  async function unassign (d: Due) {
    const { error } = await supabase.rpc('unassign_ledger_payment', { kind: d.kind, ref: d.ref_id })
    if (error) {
      notify.error(describeError(error))
      return
    }
    await load()
  }

  // booking a direct debit run
  const booking = ref(false)
  const run = ref<Run | null>(null)
  const runDraft = reactive({ account_id: '', category_id: '', date: new Date() as Date | null })

  function startRun (r: Run) {
    run.value = r
    Object.assign(runDraft, { account_id: r.account_id ?? (accounts.value.length === 1 ? accounts.value[0]!.id : ''), category_id: '', date: isoToDate(r.collection_date) })
    booking.value = true
  }

  async function bookRun () {
    const { data, error } = await supabase.rpc('book_sepa_run', { run: run.value!.id, account: runDraft.account_id, category: runDraft.category_id, on_date: dateToIso(runDraft.date) })
    if (error) {
      notify.error(describeError(error))
      return false
    }
    notify.success(data?.status === 'pending' ? 'Zur Freigabe vorgelegt' : 'Verbucht')
    await load()
    return true
  }
</script>

<style scoped>
.year-select {
  max-width: 140px;
}
</style>
