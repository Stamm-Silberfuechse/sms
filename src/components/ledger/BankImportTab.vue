<template>
  <v-card variant="flat">
    <div class="px-4 pt-4">
      <p class="text-body-medium text-medium-emphasis mb-0">
        Umsätze aus dem Online-Banking (CSV, CAMT.053 oder MT940) je Konto einlesen. Eine Zeile wird erst zur Buchung, wenn du sie als Entwurf
        anlegst oder mit einer vorhandenen Buchung verknüpfst; schon importierte Zeilen erkennt das SMS wieder.
      </p>
    </div>

    <ListToolbar>
      <template #filters>
        <v-select
          v-model="account"
          class="account-filter"
          data-test="bank-account-filter"
          item-title="name"
          item-value="id"
          :items="[{ id: '', name: 'Alle Konten' }, ...bankAccounts]"
          label="Konto"
        />

        <FilterChips v-model="show" :items="[{ title: 'Offen', value: 'open' }, { title: 'Alle', value: 'all' }]" mandatory />
      </template>

      <template #actions>
        <v-btn
          v-if="canWrite && openWithout.length > 0"
          data-test="bank-draft-all"
          :loading="bulkBusy"
          prepend-icon="mdi-pencil-plus-outline"
          variant="text"
          @click="draftAll"
        >{{ openWithout.length }} ohne Vorschlag als Entwurf</v-btn>

        <v-btn
          v-if="canWrite"
          color="primary"
          data-test="bank-import"
          prepend-icon="mdi-file-import-outline"
          @click="start"
        >Datei importieren</v-btn>
      </template>
    </ListToolbar>

    <v-expansion-panels v-if="imports.length > 0" class="px-4 pb-4" flat>
      <v-expansion-panel class="border" data-test="bank-imports">
        <v-expansion-panel-title>
          Importe und Abgleich
          <v-chip
            v-if="lastDiff !== null"
            class="ml-3"
            :color="lastDiff === 0 ? 'success' : 'warning'"
            size="small"
            variant="tonal"
          >{{ lastDiff === 0 ? 'Kontostand stimmt' : `Differenz ${formatCents(lastDiff)}` }}</v-chip>
        </v-expansion-panel-title>

        <v-expansion-panel-text>
          <v-data-table
            density="compact"
            :headers="importHeaders"
            hide-default-footer
            :items="imports"
            :items-per-page="-1"
            mobile-breakpoint="md"
          >
            <template #[`item.account`]="{ item }">{{ accountName(item.account_id) }}</template>
            <template #[`item.period`]="{ item }">{{ item.period_from ? `${formatDate(item.period_from)} – ${formatDate(item.period_to!)}` : '–' }}</template>
            <template #[`item.lines`]="{ item }">{{ item.lines_new }} neu von {{ item.lines_total }}</template>
            <template #[`item.closing`]="{ item }">{{ item.closing_cents === null ? '–' : `${formatCents(item.closing_cents)} am ${formatDate(item.closing_date!)}` }}</template>
            <template #[`item.book`]="{ item }">{{ item.book_cents === null ? '–' : formatCents(item.book_cents) }}</template>

            <template #[`item.diff`]="{ item }">
              <span v-if="item.closing_cents === null || item.book_cents === null" class="text-medium-emphasis">–</span>

              <v-chip
                v-else
                :color="item.closing_cents - item.book_cents === 0 ? 'success' : 'warning'"
                size="small"
                variant="tonal"
              >{{ formatCents(item.closing_cents - item.book_cents) }}</v-chip>
            </template>
          </v-data-table>

          <p class="text-body-small text-medium-emphasis mt-2 mb-0">
            Kontostand laut Bank (aus CAMT- und MT940-Dateien) neben dem Stand im Kassenbuch am selben Tag. Eine Differenz heißt: Es fehlen Buchungen
            oder sie sind noch nicht gebucht.
          </p>
        </v-expansion-panel-text>
      </v-expansion-panel>
    </v-expansion-panels>

    <v-data-table
      class="elevation-0"
      data-test="bank-lines"
      :headers="headers"
      hover
      :items="lines"
      :items-per-page="25"
      :loading="loading"
      loading-text="Lade Umsätze …"
      mobile-breakpoint="md"
      :no-data-text="show === 'open' ? 'Keine offenen Umsätze' : 'Noch keine Umsätze importiert'"
    >
      <template #[`item.booking_date`]="{ item }">{{ formatDate(item.booking_date) }}</template>

      <template #[`item.counterparty`]="{ item }">
        <div class="py-1">
          <div>{{ item.counterparty || '–' }}<span v-if="item.iban_hint" class="text-medium-emphasis"> · …{{ item.iban_hint }}</span></div>
          <div class="text-body-small text-medium-emphasis purpose">{{ item.purpose }}</div>
        </div>
      </template>

      <template #[`item.amount_cents`]="{ item }">
        <span :class="item.direction === 'in' ? 'text-success' : ''">{{ item.direction === 'in' ? '+' : '−' }}{{ formatCents(item.amount_cents) }}</span>
      </template>

      <template #[`item.state`]="{ item }">
        <div class="d-flex flex-wrap ga-1 py-1">
          <v-chip v-if="item.status === 'ignored'" size="small" variant="tonal">ignoriert</v-chip>

          <v-chip
            v-else-if="item.entry_id"
            :color="item.entry_status === 'booked' ? 'success' : 'primary'"
            size="small"
            variant="tonal"
          >{{ entryLabel(item) }}</v-chip>

          <template v-else>
            <v-btn
              v-for="c in item.suggestions.entries"
              :key="c.id"
              data-test="bank-link"
              :disabled="!canWrite"
              prepend-icon="mdi-link-variant"
              size="small"
              variant="tonal"
              @click="link(item, c.id)"
            >{{ formatDate(c.entry_date) }} · {{ c.receipt_no ? `Nr. ${c.receipt_no}` : statusText(c.status) }} · {{ c.text }}</v-btn>
          </template>

          <template v-if="item.status === 'open'">
            <v-chip
              v-for="d in item.suggestions.dues"
              :key="d.ref_id"
              color="pal-green"
              data-test="bank-due"
              :disabled="!canAssign || item.entry_status !== 'booked'"
              prepend-icon="mdi-account-cash-outline"
              size="small"
              variant="tonal"
              @click="assign(item, d)"
            >
              {{ d.person_name }} · {{ d.label }}
              <v-tooltip activator="parent" location="top">
                {{ d.why.join(', ') }}. {{ item.entry_status === 'booked' ? 'Klicken: Zahlung dieser Forderung zuordnen.' : 'Nach dem Buchen lässt sich die Zahlung hier zuordnen.' }}
              </v-tooltip>
            </v-chip>
          </template>
        </div>
      </template>

      <template #[`item.actions`]="{ item }">
        <div v-if="canWrite" class="d-flex justify-end">
          <v-btn
            v-if="!item.entry_id && item.status === 'open'"
            data-test="bank-draft"
            size="small"
            variant="text"
            @click="openDraft(item)"
          >Entwurf</v-btn>

          <v-menu>
            <template #activator="{ props }">
              <v-btn
                v-bind="props"
                aria-label="Mehr"
                icon="mdi-dots-vertical"
                size="small"
                variant="text"
              />
            </template>

            <v-list density="compact">
              <v-list-item v-if="item.entry_id" prepend-icon="mdi-link-variant-off" title="Verknüpfung lösen" @click="unlink(item)" />
              <v-list-item v-else-if="item.status === 'open'" prepend-icon="mdi-eye-off-outline" title="Ignorieren" @click="ignore(item, true)" />
              <v-list-item v-else prepend-icon="mdi-eye-outline" title="Wieder öffnen" @click="ignore(item, false)" />
              <v-list-item v-if="item.entry_id" prepend-icon="mdi-format-list-bulleted" title="Zu den Buchungen" :to="{ query: { tab: 'entries', status: item.entry_status === 'booked' ? 'booked' : 'draft' } }" />
            </v-list>
          </v-menu>
        </div>
      </template>
    </v-data-table>

    <FormDialog
      v-model="importOpen"
      :max-width="560"
      :on-submit="upload"
      submit-text="Importieren"
      title="Kontoauszug importieren"
    >
      <div class="form-grid">
        <v-select
          v-model="draft.account_id"
          class="full"
          data-test="bank-import-account"
          item-title="name"
          item-value="id"
          :items="bankAccounts.filter(a => a.active)"
          label="Konto"
          :rules="[(v: string) => !!v || 'Bitte ein Konto wählen']"
        />

        <v-file-input
          v-model="draft.file"
          accept=".csv,.txt,.xml,.sta,.mt940,.940,text/csv,text/xml,application/xml"
          class="full"
          data-test="bank-import-file"
          hint="CSV-Export, CAMT.053 (XML) oder MT940 aus dem Online-Banking, bis 5 MB"
          label="Datei"
          persistent-hint
          :rules="[(v: File | File[] | null) => !!v || 'Bitte eine Datei wählen']"
        />
      </div>
    </FormDialog>

    <FormDialog
      v-model="draftOpen"
      :max-width="460"
      :on-submit="makeDraft"
      submit-text="Entwurf anlegen"
      title="Als Entwurf anlegen"
    >
      <p v-if="current" class="text-body-medium mb-4">
        {{ formatDate(current.booking_date) }} · {{ current.direction === 'in' ? '+' : '−' }}{{ formatCents(current.amount_cents) }} · {{ current.counterparty }}
      </p>

      <v-select
        v-model="draftCategory"
        clearable
        data-test="bank-draft-category"
        hint="optional; Aufteilung, Belege und Buchen danach unter Buchungen"
        item-title="name"
        item-value="id"
        :items="categories"
        label="Kategorie"
        persistent-hint
      />
    </FormDialog>
  </v-card>
</template>

<script lang="ts" setup>
  import type { LedgerAccount, LedgerCategory } from '@/types/db'
  // Bank import of the cash book (#18): statement files are read by sms-api (routes/bank-import.js); their rows are linked to bookings,
  // become drafts or are ignored (database functions ledger_line_*), and incoming money can pay open claims (assign_ledger_payment).
  import { computed, onMounted, reactive, ref, watch } from 'vue'
  import FormDialog from '@/components/FormDialog.vue'
  import FilterChips from '@/components/ui/FilterChips.vue'
  import ListToolbar from '@/components/ui/ListToolbar.vue'
  import { confirm } from '@/composables/confirm'
  import { useNotify } from '@/composables/notify'
  import { describeError, supabase } from '@/plugins/supabase'
  import { useSessionStore } from '@/stores/session'
  import { api, ApiError, apiUpload } from '@/utils/api'
  import { formatDate } from '@/utils/format'
  import { formatCents } from '@/utils/money'

  interface EntrySuggestion { id: string, entry_date: string, text: string, status: string, receipt_no: number | null }
  interface DueSuggestion { kind: 'fee' | 'event', ref_id: string, person_name: string, label: string, why: string[] }
  interface BankLine {
    id: string
    account_id: string
    booking_date: string
    direction: 'in' | 'out'
    amount_cents: number
    counterparty: string
    iban_hint: string
    purpose: string
    status: 'open' | 'ignored'
    entry_id: string | null
    entry_status: string | null
    entry_text: string | null
    entry_receipt_no: number | null
    suggestions: { entries: EntrySuggestion[], dues: DueSuggestion[] }
  }
  interface BankImport {
    id: string
    account_id: string
    name: string
    lines_total: number
    lines_new: number
    period_from: string | null
    period_to: string | null
    closing_cents: number | null
    closing_date: string | null
    book_cents: number | null
  }
  interface ImportResult { total: number, added: number, duplicates: number, closing: { cents: number, date: string } | null, book_cents: number | null }

  const session = useSessionStore()
  const notify = useNotify()
  const canWrite = computed(() => session.can('ledger.write'))
  const canAssign = computed(() => session.can('ledger.write') && session.can('fees.write'))
  const headers = [
    { title: 'Datum', key: 'booking_date', width: 110 },
    { title: 'Gegenseite und Verwendungszweck', key: 'counterparty', sortable: false },
    { title: 'Betrag', key: 'amount_cents', align: 'end' as const, width: 120 },
    { title: 'Buchung / Vorschläge', key: 'state', sortable: false },
    { title: '', key: 'actions', sortable: false, align: 'end' as const },
  ]
  const importHeaders = [
    { title: 'Datei', key: 'name', sortable: false },
    { title: 'Konto', key: 'account', sortable: false },
    { title: 'Zeitraum', key: 'period', sortable: false },
    { title: 'Zeilen', key: 'lines', sortable: false },
    { title: 'Kontostand laut Bank', key: 'closing', sortable: false, align: 'end' as const },
    { title: 'Laut Kassenbuch', key: 'book', sortable: false, align: 'end' as const },
    { title: 'Differenz', key: 'diff', sortable: false, align: 'end' as const },
  ]

  const accounts = ref<LedgerAccount[]>([])
  const categories = ref<LedgerCategory[]>([])
  const lines = ref<BankLine[]>([])
  const imports = ref<BankImport[]>([])
  const account = ref('')
  const show = ref<'open' | 'all'>('open')
  const loading = ref(true)
  const bulkBusy = ref(false)
  const importOpen = ref(false)
  const draftOpen = ref(false)
  const current = ref<BankLine | null>(null)
  const draftCategory = ref<string | null>(null)
  const draft = reactive({ account_id: '', file: null as File | File[] | null })

  const bankAccounts = computed(() => accounts.value.filter(a => a.kind === 'bank'))
  const accountName = (id: string) => accounts.value.find(a => a.id === id)?.name ?? '–'
  const openWithout = computed(() => lines.value.filter(l => l.status === 'open' && !l.entry_id && l.suggestions.entries.length === 0))
  const lastDiff = computed(() => {
    const last = imports.value.find(i => i.closing_cents !== null && i.book_cents !== null)
    return last ? last.closing_cents! - last.book_cents! : null
  })
  const statusText = (s: string) => ({ draft: 'Entwurf', pending: 'wartet auf Freigabe', booked: 'gebucht' } as Record<string, string>)[s] ?? s
  function entryLabel (l: BankLine) {
    return l.entry_status === 'booked' && l.entry_receipt_no
      ? `Buchung Nr. ${l.entry_receipt_no}`
      : statusText(l.entry_status ?? '')
  }

  async function load () {
    loading.value = true
    const org = session.org!.id
    const q = new URLSearchParams({ org, show: show.value, ...(account.value ? { account: account.value } : {}) })
    try {
      const res = await api<{ lines: BankLine[], imports: BankImport[] }>(`/ledger/bank-lines?${q}`)
      lines.value = res.lines
      imports.value = res.imports
    } catch (error) {
      notify.error(error instanceof ApiError ? error.message : 'Die Umsätze ließen sich nicht laden.')
    }
    loading.value = false
  }

  onMounted(async () => {
    const org = session.org!.id
    const [a, c] = await Promise.all([
      supabase.from('ledger_accounts').select('*').eq('organization_id', org).order('sort').order('name'),
      supabase.from('ledger_categories').select('*').eq('organization_id', org).eq('active', true).order('sort').order('name'),
    ])
    accounts.value = (a.data ?? []) as LedgerAccount[]
    categories.value = (c.data ?? []) as LedgerCategory[]
    await load()
  })
  watch([account, show], load)

  function start () {
    const active = bankAccounts.value.filter(a => a.active)
    Object.assign(draft, { account_id: account.value || (active.length === 1 ? active[0]!.id : ''), file: null })
    importOpen.value = true
  }

  async function upload () {
    const file = (Array.isArray(draft.file) ? draft.file[0] : draft.file) ?? null
    if (!file) {
      return false
    }
    const q = new URLSearchParams({ org: session.org!.id, account: draft.account_id, name: file.name })
    let res: ImportResult
    try {
      res = await apiUpload<ImportResult>(`/ledger/bank-import?${q}`, new Blob([file], { type: 'application/octet-stream' }))
    } catch (error) {
      notify.error(error instanceof ApiError ? error.message : 'Import fehlgeschlagen.')
      return false
    }
    const parts = [`${res.total} Umsätze gelesen, ${res.added} neu`]
    if (res.duplicates > 0) {
      parts.push(`${res.duplicates} waren schon importiert`)
    }
    if (res.closing && res.book_cents !== null) {
      parts.push(res.closing.cents === res.book_cents ? 'Kontostand stimmt mit dem Kassenbuch überein' : `Kontostand laut Bank ${formatCents(res.closing.cents)}, laut Kassenbuch ${formatCents(res.book_cents)}`)
    }
    notify.success(parts.join('; '))
    account.value = draft.account_id
    show.value = 'open'
    await load()
    return true
  }

  async function rpc (fn: string, args: Record<string, unknown>, done?: string) {
    const { error } = await supabase.rpc(fn, args)
    if (error) {
      notify.error(describeError(error))
      return false
    }
    if (done) {
      notify.success(done)
    }
    await load()
    return true
  }

  const link = (l: BankLine, entry: string) => rpc('ledger_line_link', { line: l.id, entry }, 'Verknüpft')
  const unlink = (l: BankLine) => rpc('ledger_line_unlink', { line: l.id }, 'Verknüpfung gelöst')
  const ignore = (l: BankLine, ignored: boolean) => rpc('ledger_line_ignore', { line: l.id, ignored })

  function openDraft (l: BankLine) {
    current.value = l
    draftCategory.value = null
    draftOpen.value = true
  }

  async function makeDraft () {
    return rpc('ledger_line_draft', { line: current.value!.id, category: draftCategory.value }, 'Entwurf angelegt')
  }

  async function draftAll () {
    const todo = openWithout.value
    if (!await confirm({ title: `${todo.length} Umsätze als Entwürfe anlegen?`, text: 'Für jede Zeile ohne passende Buchung entsteht ein Entwurf. Kategorie, Beleg und Buchen folgen unter Buchungen.', action: 'Anlegen' })) {
      return
    }
    bulkBusy.value = true
    let made = 0
    for (const l of todo) {
      const { error } = await supabase.rpc('ledger_line_draft', { line: l.id, category: null })
      if (error) {
        notify.error(describeError(error))
        break
      }
      made++
    }
    bulkBusy.value = false
    notify.success(`${made} Entwürfe angelegt`)
    await load()
  }

  async function assign (l: BankLine, d: DueSuggestion) {
    if (!l.entry_id || l.entry_status !== 'booked') {
      return
    }
    await rpc('assign_ledger_payment', { kind: d.kind, ref: d.ref_id, entry: l.entry_id }, `Zahlung zugeordnet: ${d.person_name}`)
  }
</script>

<style scoped>
  .account-filter {
    min-width: 200px;
    max-width: 260px;
  }

  .purpose {
    max-width: 420px;
    overflow-wrap: anywhere;
  }
</style>
