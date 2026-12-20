<template>
  <v-card variant="flat">
    <div class="pa-4 d-flex flex-wrap align-center ga-3">
      <SearchField v-model="filters.text" />

      <v-badge :content="filterCount" :model-value="filterCount > 0">
        <v-btn
          data-test="filter-toggle"
          prepend-icon="mdi-filter-variant"
          variant="tonal"
          @click="showFilters = !showFilters"
        >Filter</v-btn>
      </v-badge>

      <FilterChips
        v-model="status"
        :items="[{ title: 'Alle', value: 'all' }, { title: 'Entwürfe', value: 'draft' }, { title: 'Wartet auf Freigabe', value: 'pending' }, { title: 'Gebucht', value: 'booked' }]"
        mandatory
      />

      <v-spacer />

      <v-menu>
        <template #activator="{ props: menu }">
          <v-btn
            v-bind="menu"
            data-test="export-menu"
            prepend-icon="mdi-download-outline"
            variant="text"
          >Export</v-btn>
        </template>

        <v-list density="compact">
          <v-list-item data-test="export-csv" title="CSV (Excel)" @click="exportEntriesCsv(shown, lookups)" />
          <v-list-item data-test="export-xlsx" title="Excel (.xlsx)" @click="exportEntriesXlsx(shown, lookups)" />
        </v-list>
      </v-menu>

      <template v-if="canWrite">
        <v-btn prepend-icon="mdi-swap-horizontal" variant="tonal" @click="transfer?.show()">Umbuchung</v-btn>

        <v-btn
          color="primary"
          data-test="new-entry"
          prepend-icon="mdi-plus"
          variant="flat"
          @click="dialog?.show(null)"
        >Buchung</v-btn>
      </template>
    </div>

    <v-expand-transition>
      <div v-if="showFilters" class="px-4 pb-4" data-test="filter-panel">
        <div class="form-grid">
          <v-date-input
            v-model="fromDate"
            clearable
            density="compact"
            hide-details
            label="Von"
          />

          <v-date-input
            v-model="toDate"
            clearable
            density="compact"
            hide-details
            label="Bis"
          />

          <v-select
            v-model="filters.accountId"
            clearable
            density="compact"
            hide-details
            item-title="name"
            item-value="id"
            :items="accounts"
            label="Konto"
          />

          <v-select
            v-model="filters.categoryId"
            clearable
            density="compact"
            hide-details
            item-title="name"
            item-value="id"
            :items="categories"
            label="Kategorie"
          />

          <v-select
            v-model="filters.actionId"
            clearable
            density="compact"
            hide-details
            item-title="name"
            item-value="id"
            :items="actions"
            label="Aktion / Fahrt"
          />

          <v-select
            v-model="filters.groupId"
            clearable
            density="compact"
            hide-details
            item-title="name"
            item-value="id"
            :items="groups"
            label="Stufe / Gruppe"
          />

          <v-text-field
            v-model="filters.min"
            density="compact"
            hide-details
            inputmode="decimal"
            label="Betrag ab (€)"
          />

          <v-text-field
            v-model="filters.max"
            density="compact"
            hide-details
            inputmode="decimal"
            label="Betrag bis (€)"
          />

          <FilterChips
            v-model="filters.receipt"
            class="full"
            :items="[{ title: 'Beleg egal', value: 'all' }, { title: 'Mit Beleg', value: 'with' }, { title: 'Ohne Beleg', value: 'without' }]"
            mandatory
          />

          <v-btn
            class="full"
            :disabled="filterCount === 0"
            prepend-icon="mdi-filter-remove-outline"
            variant="text"
            @click="Object.assign(filters, emptyFilters())"
          >Filter zurücksetzen</v-btn>
        </div>
      </div>
    </v-expand-transition>

    <v-data-table
      density="comfortable"
      :headers="headers"
      :items="shown"
      :loading="loading"
      loading-text="Lädt …"
      no-data-text="Noch keine Buchung"
      :sort-by="[{ key: 'entry_date', order: 'desc' }]"
    >
      <template #[`item.receipt`]="{ item }">
        <v-chip v-if="item.status === 'draft'" size="x-small" variant="tonal">Entwurf</v-chip>
        <v-chip v-else-if="item.status === 'pending'" color="warning" size="x-small" variant="tonal">wartet auf Freigabe</v-chip>
        <span v-else :class="{ 'text-decoration-line-through': item.status === 'reversed' }">{{ receiptLabel(item) }}</span>
      </template>

      <template #[`item.entry_date`]="{ item }">{{ formatDate(item.entry_date) }}</template>
      <template #[`item.account`]="{ item }">{{ accountName(item.account_id) }}</template>

      <template #[`item.text`]="{ item }">
        <span :class="{ 'text-medium-emphasis': item.status === 'reversed' }">{{ item.text }}</span>
        <v-icon v-if="item.kind === 'transfer'" class="ml-1" icon="mdi-swap-horizontal" size="x-small" />
        <v-chip v-if="item.status === 'reversed'" class="ml-2" size="x-small" variant="tonal">storniert</v-chip>
        <div v-if="item.status === 'draft' && item.reject_note" class="text-body-small text-error">Zurückgewiesen: {{ item.reject_note }}</div>
        <v-chip v-else-if="item.reverses_id" class="ml-2" size="x-small" variant="tonal">Storno</v-chip>
      </template>

      <template #[`item.assignment`]="{ item }">
        <div v-for="s in item.ledger_splits ?? []" :key="s.id" class="text-body-small">
          {{ assignment(s) }}<span v-if="(item.ledger_splits?.length ?? 0) > 1" class="text-medium-emphasis"> · {{ formatCents(s.amount_cents) }}</span>
        </div>
      </template>

      <template #[`item.receipts`]="{ item }">
        <v-btn
          :aria-label="`Belege (${item.ledger_receipts?.length ?? 0})`"
          :color="(item.ledger_receipts?.length ?? 0) === 0 && item.status === 'booked' && item.kind === 'entry' && !item.reverses_id ? 'warning' : undefined"
          data-test="receipts-btn"
          prepend-icon="mdi-paperclip"
          size="small"
          variant="text"
          @click="receiptsDialog?.show(item)"
        >{{ item.ledger_receipts?.length ?? 0 }}</v-btn>
      </template>

      <template #[`item.amount`]="{ item }">
        <span :class="signedCents(item) < 0 ? 'text-error' : 'text-success'">{{ formatCents(signedCents(item)) }}</span>
      </template>

      <template #[`item.actions`]="{ item }">
        <div v-if="canWrite || (item.status === 'pending' && session.can('ledger.approve'))" class="d-flex justify-end ga-1">
          <template v-if="item.status === 'draft' && item.kind === 'entry'">
            <v-btn
              aria-label="Entwurf bearbeiten"
              icon="mdi-pencil-outline"
              size="small"
              variant="text"
              @click="dialog?.show(item)"
            />

            <v-btn size="small" variant="text" @click="bookDraft(item)">Buchen</v-btn>

            <v-btn
              aria-label="Entwurf löschen"
              icon="mdi-delete-outline"
              size="small"
              variant="text"
              @click="removeDraft(item)"
            />
          </template>

          <template v-else-if="item.status === 'pending'">
            <template v-if="session.can('ledger.approve') && item.submitted_by !== session.accountId">
              <v-btn
                color="primary"
                data-test="approve"
                size="small"
                variant="text"
                @click="approve(item)"
              >Freigeben</v-btn>

              <v-btn data-test="reject" size="small" variant="text" @click="askReject(item)">Zurückweisen</v-btn>
            </template>

            <v-btn
              v-else-if="item.submitted_by === session.accountId"
              data-test="withdraw"
              size="small"
              variant="text"
              @click="reject(item, '')"
            >Zurückziehen</v-btn>
          </template>

          <v-btn
            v-else-if="canReverse(item)"
            prepend-icon="mdi-undo"
            size="small"
            variant="text"
            @click="reverse(item)"
          >Stornieren</v-btn>
        </div>
      </template>
    </v-data-table>

    <EntryDialog
      ref="dialog"
      :accounts="activeAccounts"
      :actions="actions"
      :categories="categories.filter(c => c.active)"
      :groups="groups"
      @saved="load"
    />

    <TransferDialog ref="transfer" :accounts="activeAccounts" @saved="load" />
    <ReceiptsDialog ref="receiptsDialog" @changed="load" />

    <FormDialog
      v-model="rejecting"
      :max-width="480"
      :on-submit="sendBack"
      submit-text="Zurückweisen"
      title="Buchung zurückweisen"
    >
      <v-text-field
        v-model="rejectNote"
        data-test="reject-note"
        hint="Die Kassenwartin oder der Kassenwart sieht den Grund am Entwurf."
        label="Grund"
        persistent-hint
      />
    </FormDialog>
  </v-card>
</template>

<script lang="ts" setup>
  import type { LedgerAccount, LedgerAction, LedgerCategory, LedgerEntry, LedgerSplit } from '@/types/db'
  // All bookings: drafts can be edited, booked and deleted; booked entries are frozen and can only be reversed (storno).
  import { computed, onMounted, reactive, ref } from 'vue'
  import { useRoute } from 'vue-router'
  import FormDialog from '@/components/FormDialog.vue'
  import EntryDialog from '@/components/ledger/EntryDialog.vue'
  import ReceiptsDialog from '@/components/ledger/ReceiptsDialog.vue'
  import TransferDialog from '@/components/ledger/TransferDialog.vue'
  import FilterChips from '@/components/ui/FilterChips.vue'
  import SearchField from '@/components/ui/SearchField.vue'
  import { confirm } from '@/composables/confirm'
  import { useNotify } from '@/composables/notify'
  import { describeError, supabase } from '@/plugins/supabase'
  import { useSessionStore } from '@/stores/session'
  import { dateToIso, formatDate, isoToDate } from '@/utils/format'
  import { activeFilterCount, canReverse, emptyFilters, filterEntries, receiptLabel, signedCents } from '@/utils/ledger'
  import { exportEntriesCsv, exportEntriesXlsx } from '@/utils/ledgerExport'
  import { formatCents } from '@/utils/money'

  const session = useSessionStore()
  const notify = useNotify()
  const canWrite = computed(() => session.can('ledger.write'))
  const headers = [
    { title: 'Beleg-Nr.', key: 'receipt', sortable: false },
    { title: 'Datum', key: 'entry_date' },
    { title: 'Konto', key: 'account', sortable: false },
    { title: 'Text', key: 'text' },
    { title: 'Zuordnung', key: 'assignment', sortable: false },
    { title: 'Belege', key: 'receipts', sortable: false, align: 'center' as const },
    { title: 'Betrag', key: 'amount', sortable: false, align: 'end' as const },
    { title: '', key: 'actions', sortable: false, align: 'end' as const },
  ]
  const dialog = ref<InstanceType<typeof EntryDialog>>()
  const transfer = ref<InstanceType<typeof TransferDialog>>()
  const receiptsDialog = ref<InstanceType<typeof ReceiptsDialog>>()
  const entries = ref<LedgerEntry[]>([])
  const accounts = ref<LedgerAccount[]>([])
  const categories = ref<LedgerCategory[]>([])
  const actions = ref<LedgerAction[]>([])
  const groups = ref<{ id: string, name: string }[]>([])
  const loading = ref(true)
  const route = useRoute()
  // the cards of "Offene Punkte" link here with a preset
  const status = ref(['draft', 'pending', 'booked'].includes(String(route.query.status)) ? String(route.query.status) : 'all')
  const activeAccounts = computed(() => accounts.value.filter(a => a.active))

  const filters = reactive({ ...emptyFilters(), actionId: typeof route.query.action === 'string' ? route.query.action : null, receipt: (['with', 'without'].includes(String(route.query.receipt)) ? route.query.receipt : 'all') as 'all' | 'with' | 'without' })
  const showFilters = ref(filters.receipt !== 'all' || !!filters.actionId)
  const filterCount = computed(() => activeFilterCount(filters))
  const fromDate = computed({ get: () => isoToDate(filters.from), set: (d: Date | null) => {
    filters.from = dateToIso(d)
  } })
  const toDate = computed({ get: () => isoToDate(filters.to), set: (d: Date | null) => {
    filters.to = dateToIso(d)
  } })
  const byStatus = (e: LedgerEntry) => status.value === 'all' || (status.value === 'draft' || status.value === 'pending' ? e.status === status.value : e.status === 'booked' || e.status === 'reversed')
  const shown = computed(() => filterEntries(entries.value.filter(e => byStatus(e)), filters))

  const lookups = {
    account: (id: string) => accounts.value.find(a => a.id === id)?.name ?? '',
    category: (id: string | null) => categories.value.find(c => c.id === id)?.name ?? '',
    action: (id: string | null) => actions.value.find(a => a.id === id)?.name ?? '',
    group: (id: string | null) => groups.value.find(g => g.id === id)?.name ?? '',
  }
  const accountName = (id: string) => accounts.value.find(a => a.id === id)?.name ?? '–'
  function assignment (s: LedgerSplit) {
    return [categories.value.find(c => c.id === s.category_id)?.name, actions.value.find(a => a.id === s.action_id)?.name, groups.value.find(g => g.id === s.group_id)?.name]
      .filter(Boolean)
      .join(' · ') || '–'
  }

  async function load () {
    const org = session.org!.id
    const [e, a, c, ac, g] = await Promise.all([
      supabase.from('ledger_entries').select('*, ledger_splits(*), ledger_receipts(id)').eq('organization_id', org).order('entry_date', { ascending: false }).order('created_at', { ascending: false }).limit(5000),
      supabase.from('ledger_accounts').select('*').eq('organization_id', org).order('name'),
      supabase.from('ledger_categories').select('*').eq('organization_id', org).order('name'),
      supabase.from('ledger_actions').select('*').eq('organization_id', org).order('name'),
      supabase.from('groups').select('id, name').eq('organization_id', org).order('name'),
    ])
    entries.value = (e.data ?? []) as LedgerEntry[]
    accounts.value = (a.data ?? []) as LedgerAccount[]
    categories.value = (c.data ?? []) as LedgerCategory[]
    actions.value = (ac.data ?? []) as LedgerAction[]
    groups.value = (g.data ?? []) as { id: string, name: string }[]
    loading.value = false
  }
  onMounted(load)

  async function bookDraft (e: LedgerEntry) {
    const { data, error } = await supabase.rpc('book_ledger_entry', { entry: e.id })
    if (error) {
      notify.error(describeError(error))
      return
    }
    notify.success(data?.status === 'pending' ? 'Zur Freigabe vorgelegt' : 'Gebucht')
    await load()
  }

  async function approve (e: LedgerEntry) {
    const { error } = await supabase.rpc('approve_ledger_entry', { entry: e.id })
    if (error) {
      notify.error(describeError(error))
      return
    }
    notify.success('Freigegeben und gebucht')
    await load()
  }

  const rejecting = ref(false)
  const rejectNote = ref('')
  let rejectId = ''
  function askReject (e: LedgerEntry) {
    rejectId = e.id
    rejectNote.value = ''
    rejecting.value = true
  }

  async function reject (e: LedgerEntry, note: string) {
    const { error } = await supabase.rpc('reject_ledger_entry', { entry: e.id, note })
    if (error) {
      notify.error(describeError(error))
      return false
    }
    notify.success(note || e.submitted_by !== session.accountId ? 'Zurückgewiesen' : 'Zurückgezogen')
    await load()
    return true
  }

  const sendBack = () => reject({ id: rejectId, submitted_by: null } as LedgerEntry, rejectNote.value)

  async function removeDraft (e: LedgerEntry) {
    if (!(await confirm({ title: 'Entwurf löschen', text: `„${e.text}“ wird gelöscht.` }))) {
      return
    }
    const { error } = await supabase.from('ledger_entries').delete().eq('id', e.id)
    if (error) {
      notify.error(describeError(error))
      return
    }
    await load()
  }

  async function reverse (e: LedgerEntry) {
    const side = e.transfer_id ? ' Beide Seiten der Umbuchung werden storniert.' : ''
    if (!(await confirm({ title: 'Buchung stornieren', text: `Die Buchung bleibt erhalten; eine Gegenbuchung hebt sie auf.${side}`, action: 'Stornieren' }))) {
      return
    }
    const { error } = await supabase.rpc('reverse_ledger_entry', { entry: e.id, reason: '' })
    if (error) {
      notify.error(describeError(error))
      return
    }
    notify.success('Storniert')
    await load()
  }
</script>
