<template>
  <v-card variant="flat">
    <div class="pa-4 d-flex flex-wrap align-center ga-3">
      <p class="text-body-medium text-medium-emphasis mb-0">Kassensturz der Barkassen: Soll laut Kassenbuch gegen Ist beim Zählen, mit Unterschrift. Ein Protokoll lässt sich nicht mehr ändern.</p>
      <v-spacer />

      <v-btn
        v-if="canWrite"
        color="primary"
        data-test="new-count"
        prepend-icon="mdi-cash-check"
        variant="flat"
        @click="start"
      >Kassensturz durchführen</v-btn>
    </div>

    <v-data-table
      density="comfortable"
      :headers="headers"
      :items="counts"
      :loading="loading"
      loading-text="Lädt …"
      no-data-text="Noch kein Kassensturz"
      :sort-by="[{ key: 'counted_on', order: 'desc' }]"
    >
      <template #[`item.counted_on`]="{ item }">{{ formatDate(item.counted_on) }}</template>
      <template #[`item.account`]="{ item }">{{ accountName(item.account_id) }}</template>
      <template #[`item.target_cents`]="{ item }">{{ formatCents(item.target_cents) }}</template>
      <template #[`item.actual_cents`]="{ item }">{{ formatCents(item.actual_cents) }}</template>

      <template #[`item.difference_cents`]="{ item }">
        <v-chip :color="item.difference_cents === 0 ? 'success' : 'error'" size="small" variant="tonal">{{ formatCents(item.difference_cents) }}</v-chip>
      </template>

      <template #[`item.actions`]="{ item }">
        <v-btn
          aria-label="Protokoll als PDF"
          icon="mdi-file-pdf-box"
          size="small"
          variant="text"
          @click="pdf(item)"
        />
      </template>
    </v-data-table>

    <FormDialog
      v-model="open"
      :max-width="680"
      :on-submit="save"
      submit-text="Protokoll speichern"
      title="Kassensturz"
    >
      <div class="form-grid">
        <v-select
          v-model="draft.account_id"
          data-test="count-account"
          item-title="name"
          item-value="id"
          :items="cashBoxes"
          label="Barkasse"
          :rules="[(v: string) => !!v || 'Bitte eine Barkasse wählen']"
          @update:model-value="loadTarget"
        />

        <v-date-input v-model="draft.date" label="Datum" :rules="[(v: Date | null) => !!v || 'Bitte ein Datum']" @update:model-value="loadTarget" />

        <div class="form-section-title full">Gezählt</div>

        <div class="full denominations">
          <v-text-field
            v-for="d in DENOMINATIONS"
            :key="d"
            v-model.number="draft.counts[d]"
            :data-test="`denom-${d}`"
            density="compact"
            hide-details
            :label="formatCents(d)"
            min="0"
            type="number"
          />
        </div>

        <div class="full count-sums" data-test="count-sums">
          <div><span class="text-medium-emphasis">Soll (Kassenbuch)</span><strong>{{ target === null ? '–' : formatCents(target) }}</strong></div>
          <div><span class="text-medium-emphasis">Ist (gezählt)</span><strong>{{ formatCents(actual) }}</strong></div>

          <div>
            <span class="text-medium-emphasis">Differenz</span>
            <strong :class="target !== null && actual - target !== 0 ? 'text-error' : 'text-success'">{{ target === null ? '–' : formatCents(actual - target) }}</strong>
          </div>
        </div>

        <v-textarea
          v-model="draft.note"
          auto-grow
          class="full"
          label="Bemerkung (z. B. Erklärung der Differenz)"
          rows="1"
        />

        <v-text-field
          v-model="draft.name"
          class="full"
          label="Name der unterschreibenden Person"
          :rules="[(v: string) => !!v?.trim() || 'Bitte ausfüllen']"
        />

        <div class="full">
          <div class="text-body-small text-medium-emphasis mb-1">Unterschrift</div>
          <SignaturePad ref="pad" @change="padEmpty = $event" />
          <v-btn class="mt-1" size="small" variant="text" @click="pad?.clear()">Löschen</v-btn>
        </div>
      </div>
    </FormDialog>
  </v-card>
</template>

<script lang="ts" setup>
  import type { LedgerAccount } from '@/types/db'
  // Cash counts of the cash boxes (ledger_cash_counts): count notes and coins, compare with the book balance, sign; the protocol is kept unchanged.
  import { computed, onMounted, reactive, ref } from 'vue'
  import FormDialog from '@/components/FormDialog.vue'
  import SignaturePad from '@/components/SignaturePad.vue'
  import { useNotify } from '@/composables/notify'
  import { describeError, supabase } from '@/plugins/supabase'
  import { useSessionStore } from '@/stores/session'
  import { cashCountPdf } from '@/utils/cashCountPdf'
  import { dateToIso, formatDate } from '@/utils/format'
  import { countTotal, DENOMINATIONS } from '@/utils/ledger'
  import { formatCents } from '@/utils/money'

  interface Count {
    id: string
    account_id: string
    counted_on: string
    target_cents: number
    actual_cents: number
    difference_cents: number
    denominations: Record<string, number>
    note: string
    signed_by_name: string
    signature: string
    created_at: string
  }

  const session = useSessionStore()
  const notify = useNotify()
  const canWrite = computed(() => session.can('ledger.write'))
  const headers = [
    { title: 'Datum', key: 'counted_on' },
    { title: 'Kasse', key: 'account', sortable: false },
    { title: 'Soll', key: 'target_cents', align: 'end' as const },
    { title: 'Ist', key: 'actual_cents', align: 'end' as const },
    { title: 'Differenz', key: 'difference_cents', align: 'end' as const },
    { title: 'Unterschrift', key: 'signed_by_name' },
    { title: '', key: 'actions', sortable: false, align: 'end' as const },
  ]
  const counts = ref<Count[]>([])
  const accounts = ref<LedgerAccount[]>([])
  const loading = ref(true)
  const open = ref(false)
  const pad = ref<InstanceType<typeof SignaturePad>>()
  const padEmpty = ref(true)
  const target = ref<number | null>(null)
  const draft = reactive({ account_id: '', date: new Date() as Date | null, counts: {} as Record<string, number | null>, note: '', name: '' })
  const cashBoxes = computed(() => accounts.value.filter(a => a.kind === 'bar' && a.active))
  const actual = computed(() => countTotal(draft.counts))
  const accountName = (id: string) => accounts.value.find(a => a.id === id)?.name ?? '–'

  async function load () {
    const org = session.org!.id
    const [c, a] = await Promise.all([
      supabase.from('ledger_cash_counts').select('*').eq('organization_id', org).order('counted_on', { ascending: false }),
      supabase.from('ledger_accounts').select('*').eq('organization_id', org),
    ])
    counts.value = ((c.data ?? []) as Count[]).map(r => ({ ...r, target_cents: Number(r.target_cents), actual_cents: Number(r.actual_cents), difference_cents: Number(r.difference_cents) }))
    accounts.value = (a.data ?? []) as LedgerAccount[]
    loading.value = false
  }
  onMounted(load)

  async function loadTarget () {
    target.value = null
    if (!draft.account_id || !draft.date) {
      return
    }
    const { data } = await supabase.rpc('ledger_account_balances', { org: session.org!.id, on_date: dateToIso(draft.date) })
    const row = ((data ?? []) as Array<{ account_id: string, balance_cents: number }>).find(r => r.account_id === draft.account_id)
    target.value = row ? Number(row.balance_cents) : null
  }

  function start () {
    Object.assign(draft, { account_id: cashBoxes.value.length === 1 ? cashBoxes.value[0]!.id : '', date: new Date(), counts: {}, note: '', name: session.name ?? '' })
    target.value = null
    padEmpty.value = true
    open.value = true
    void loadTarget()
  }

  async function save () {
    const signature = pad.value?.dataUrl()
    if (!signature) {
      notify.error('Bitte unterschreiben')
      return false
    }
    const denominations = Object.fromEntries(Object.entries(draft.counts).filter(([, n]) => (Number(n) || 0) > 0).map(([k, n]) => [k, Math.trunc(Number(n))]))
    const { error } = await supabase.rpc('record_cash_count', {
      org: session.org!.id, account: draft.account_id, on_date: dateToIso(draft.date), actual: actual.value, denominations,
      note: draft.note.trim(), signed_name: draft.name.trim(), signature,
    })
    if (error) {
      notify.error(describeError(error))
      return false
    }
    notify.success('Kassensturz gespeichert')
    await load()
    return true
  }

  function pdf (c: Count) {
    return cashCountPdf({ ...c, organization: session.org?.name ?? '', account: accountName(c.account_id) })
  }
</script>

<style scoped>
.denominations {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(110px, 1fr));
  gap: 8px;
}

.count-sums {
  display: flex;
  flex-wrap: wrap;
  gap: 24px;
}

.count-sums div {
  display: flex;
  flex-direction: column;
}
</style>
