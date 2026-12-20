<template>
  <v-card variant="flat">
    <div class="pa-4 d-flex flex-wrap align-center ga-3">
      <p class="text-body-medium text-medium-emphasis mb-0">
        Kontoauszüge je Konto und Zeitraum (PDF oder Bild), verschlüsselt abgelegt. „Geprüft“ heißt: Der Auszug ist mit den Buchungen abgeglichen und die Buchungen sind vollständig.
      </p>

      <v-spacer />

      <v-btn
        v-if="canWrite"
        color="primary"
        data-test="upload-statement"
        prepend-icon="mdi-upload"
        variant="flat"
        @click="start"
      >Kontoauszug hochladen</v-btn>
    </div>

    <v-data-table
      density="comfortable"
      :headers="headers"
      :items="items"
      :loading="loading"
      loading-text="Lädt …"
      no-data-text="Noch kein Kontoauszug"
      :sort-by="[{ key: 'period_to', order: 'desc' }]"
    >
      <template #[`item.account`]="{ item }">{{ accountName(item.account_id) }}</template>
      <template #[`item.period_to`]="{ item }">{{ formatDate(item.period_from) }} – {{ formatDate(item.period_to) }}</template>
      <template #[`item.closing_cents`]="{ item }">{{ item.closing_cents === null ? '–' : formatCents(item.closing_cents) }}</template>
      <template #[`item.book`]="{ item }">{{ book.has(item.id) ? formatCents(book.get(item.id)!) : '–' }}</template>

      <template #[`item.diff`]="{ item }">
        <span v-if="item.closing_cents === null || !book.has(item.id)" class="text-medium-emphasis">–</span>

        <v-chip
          v-else
          :color="item.closing_cents - book.get(item.id)! === 0 ? 'success' : 'error'"
          size="small"
          variant="tonal"
        >{{ formatCents(item.closing_cents - book.get(item.id)!) }}</v-chip>
      </template>

      <template #[`item.status`]="{ item }">
        <v-chip v-if="item.reviewed_at" color="success" size="small" variant="tonal">geprüft {{ formatDate(item.reviewed_at) }}</v-chip>
        <v-chip v-else color="warning" size="small" variant="tonal">nicht geprüft</v-chip>
      </template>

      <template #[`item.actions`]="{ item }">
        <div class="d-flex justify-end ga-1">
          <v-btn
            aria-label="Ansehen"
            icon="mdi-eye-outline"
            size="small"
            variant="text"
            @click="view(item)"
          />

          <v-btn
            aria-label="Herunterladen"
            icon="mdi-download-outline"
            size="small"
            variant="text"
            @click="download(item)"
          />

          <template v-if="canWrite">
            <v-btn
              v-if="!item.reviewed_at"
              data-test="review-statement"
              size="small"
              variant="tonal"
              @click="review(item, true)"
            >Als geprüft markieren</v-btn>

            <v-btn
              v-else
              size="small"
              variant="text"
              @click="review(item, false)"
            >Prüfung zurücknehmen</v-btn>

            <v-btn
              v-if="!item.reviewed_at"
              aria-label="Kontoauszug löschen"
              icon="mdi-delete-outline"
              size="small"
              variant="text"
              @click="remove(item)"
            />
          </template>
        </div>
      </template>
    </v-data-table>

    <FormDialog
      v-model="open"
      :max-width="560"
      :on-submit="upload"
      submit-text="Hochladen"
      title="Kontoauszug hochladen"
    >
      <div class="form-grid">
        <v-select
          v-model="draft.account_id"
          data-test="statement-account"
          item-title="name"
          item-value="id"
          :items="accounts"
          label="Konto"
          :rules="[(v: string) => !!v || 'Bitte ein Konto wählen']"
        />

        <v-text-field
          v-model="draft.closing"
          hint="optional: der Endsaldo auf dem Auszug, zum Abgleich"
          inputmode="decimal"
          label="Endsaldo (€)"
          persistent-hint
          :rules="[(v: string) => !v?.trim() || parseCents(v) !== null || 'Bitte einen Betrag wie 1.234,56 eingeben']"
        />

        <v-date-input v-model="draft.from" label="Von" :rules="[(v: Date | null) => !!v || 'Bitte ein Datum']" />
        <v-date-input v-model="draft.to" label="Bis" :rules="[(v: Date | null) => !!v || 'Bitte ein Datum', toOk]" />

        <v-file-input
          v-model="draft.file"
          accept="application/pdf,image/jpeg,image/png,image/webp"
          class="full"
          data-test="statement-file"
          hint="PDF oder Bild, bis 10 MB"
          label="Datei"
          persistent-hint
          :rules="[(v: File | File[] | null) => !!v || 'Bitte eine Datei wählen']"
        />
      </div>
    </FormDialog>
  </v-card>
</template>

<script lang="ts" setup>
  import type { LedgerAccount, LedgerStatement } from '@/types/db'
  // Account statements (ledger_statements): upload per account and period, view, compare the closing balance with the books, mark as reviewed.
  import { computed, onMounted, reactive, ref } from 'vue'
  import FormDialog from '@/components/FormDialog.vue'
  import { confirm } from '@/composables/confirm'
  import { useNotify } from '@/composables/notify'
  import { describeError, supabase } from '@/plugins/supabase'
  import { useSessionStore } from '@/stores/session'
  import { api, apiDownload, ApiError, apiUpload, apiView } from '@/utils/api'
  import { dateToIso, formatDate } from '@/utils/format'
  import { formatCents, parseCents } from '@/utils/money'

  const session = useSessionStore()
  const notify = useNotify()
  const canWrite = computed(() => session.can('ledger.write'))
  const headers = [
    { title: 'Konto', key: 'account', sortable: false },
    { title: 'Zeitraum', key: 'period_to' },
    { title: 'Endsaldo laut Auszug', key: 'closing_cents', align: 'end' as const },
    { title: 'Buchsaldo', key: 'book', sortable: false, align: 'end' as const },
    { title: 'Differenz', key: 'diff', sortable: false, align: 'end' as const },
    { title: 'Status', key: 'status', sortable: false },
    { title: '', key: 'actions', sortable: false, align: 'end' as const },
  ]
  const items = ref<LedgerStatement[]>([])
  const accounts = ref<LedgerAccount[]>([])
  const book = ref(new Map<string, number>())
  const loading = ref(true)
  const open = ref(false)
  const draft = reactive({ account_id: '', closing: '', from: null as Date | null, to: null as Date | null, file: null as File | File[] | null })
  const toOk = (v: Date | null) => !v || !draft.from || v >= draft.from || 'Das Ende liegt vor dem Beginn'
  const accountName = (id: string) => accounts.value.find(a => a.id === id)?.name ?? '–'
  const picked = () => (Array.isArray(draft.file) ? draft.file[0] : draft.file) ?? null

  async function load () {
    const org = session.org!.id
    const [s, a, b] = await Promise.all([
      supabase.from('ledger_statements').select('*').eq('organization_id', org).order('period_to', { ascending: false }),
      supabase.from('ledger_accounts').select('*').eq('organization_id', org).order('name'),
      supabase.rpc('ledger_statement_balances', { org }),
    ])
    items.value = ((s.data ?? []) as LedgerStatement[]).map(x => ({ ...x, closing_cents: x.closing_cents === null ? null : Number(x.closing_cents) }))
    accounts.value = (a.data ?? []) as LedgerAccount[]
    book.value = new Map(((b.data ?? []) as Array<{ statement_id: string, book_cents: number }>).map(r => [r.statement_id, Number(r.book_cents)]))
    loading.value = false
  }
  onMounted(load)

  function start () {
    Object.assign(draft, { account_id: accounts.value.filter(a => a.active).length === 1 ? accounts.value.find(a => a.active)!.id : '', closing: '', from: null, to: null, file: null })
    open.value = true
  }

  async function upload () {
    const file = picked()
    if (!file) {
      return false
    }
    const q = new URLSearchParams({
      org: session.org!.id, account: draft.account_id, from: dateToIso(draft.from), to: dateToIso(draft.to), name: file.name.replace(/\.[^.]+$/, ''),
      ...(draft.closing.trim() ? { closing: String(parseCents(draft.closing)) } : {}),
    })
    try {
      await apiUpload(`/ledger/statements?${q}`, file)
    } catch (error) {
      notify.error(error instanceof ApiError ? error.message : 'Hochladen fehlgeschlagen.')
      return false
    }
    notify.success('Kontoauszug gespeichert')
    await load()
    return true
  }

  async function view (s: LedgerStatement) {
    try {
      await apiView(`/ledger/statements/${s.id}?inline=1`)
    } catch (error) {
      notify.error(error instanceof ApiError ? error.message : 'Öffnen fehlgeschlagen.')
    }
  }

  async function download (s: LedgerStatement) {
    try {
      await apiDownload(`/ledger/statements/${s.id}`, s.name)
    } catch (error) {
      notify.error(error instanceof ApiError ? error.message : 'Herunterladen fehlgeschlagen.')
    }
  }

  async function review (s: LedgerStatement, done: boolean) {
    if (done && !await confirm({ title: 'Kontoauszug als geprüft markieren?', text: 'Du bestätigst: Der Auszug ist abgeglichen und die Buchungen sind vollständig. Ein geprüfter Auszug wird aufbewahrt und nicht gelöscht.', action: 'Geprüft' })) {
      return
    }
    const { error } = await supabase.rpc('review_ledger_statement', { statement: s.id, done })
    if (error) {
      notify.error(describeError(error))
      return
    }
    await load()
  }

  async function remove (s: LedgerStatement) {
    if (!await confirm({ title: 'Kontoauszug löschen?', text: `„${s.name}“ wird gelöscht.`, action: 'Löschen' })) {
      return
    }
    try {
      await api(`/ledger/statements/${s.id}`, { method: 'DELETE' })
    } catch (error) {
      notify.error(error instanceof ApiError ? error.message : 'Löschen fehlgeschlagen.')
      return
    }
    await load()
  }
</script>
