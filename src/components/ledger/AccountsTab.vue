<template>
  <v-card variant="flat">
    <div class="pa-4 d-flex flex-wrap align-center ga-3">
      <v-switch v-model="showInactive" density="compact" hide-details label="Inaktive zeigen" />
      <v-spacer />

      <v-btn
        v-if="canWrite"
        color="primary"
        prepend-icon="mdi-plus"
        variant="flat"
        @click="edit(null)"
      >Konto anlegen</v-btn>
    </div>

    <v-data-table
      density="comfortable"
      :headers="headers"
      :items="shown"
      :loading="loading"
      loading-text="Lädt …"
      no-data-text="Noch kein Konto angelegt"
    >
      <template #[`item.name`]="{ item }">
        <v-icon class="mr-2" :icon="item.kind === 'bar' ? 'mdi-cash' : 'mdi-bank-outline'" size="small" />{{ item.name }}
        <v-chip v-if="!item.active" class="ml-2" size="x-small" variant="tonal">inaktiv</v-chip>

        <v-chip
          v-if="item.creditor_id"
          class="ml-2"
          color="primary"
          data-test="sepa-chip"
          size="x-small"
          variant="tonal"
        >Lastschriften</v-chip>
      </template>

      <template #[`item.kind`]="{ item }">{{ item.kind === 'bar' ? 'Barkasse' : 'Bankkonto' }}</template>
      <template #[`item.opening_cents`]="{ item }">{{ formatCents(item.opening_cents) }}</template>

      <template #[`item.balance`]="{ item }">
        <span class="font-weight-medium" data-test="balance">{{ balances.has(item.id) ? formatCents(balances.get(item.id)!) : '–' }}</span>
      </template>

      <template #[`item.opening_date`]="{ item }">{{ formatDate(item.opening_date) }}</template>

      <template #[`item.actions`]="{ item }">
        <v-btn
          aria-label="Verlauf des Kontostands"
          icon="mdi-chart-line"
          size="small"
          variant="text"
          @click="showHistory(item)"
        />

        <v-btn
          v-if="canWrite"
          aria-label="Konto bearbeiten"
          icon="mdi-pencil-outline"
          size="small"
          variant="text"
          @click="edit(item)"
        />
      </template>
    </v-data-table>

    <v-dialog v-model="historyOpen" max-width="720">
      <v-card data-test="history-dialog" rounded="lg" :subtitle="`Kontostand am Monatsende`" :title="historyTitle">
        <v-card-text>
          <v-progress-linear v-if="historyLoading" indeterminate />

          <template v-else-if="history.length > 1">
            <v-sparkline
              auto-draw
              color="primary"
              :gradient="['#B71C1C', '#F44336']"
              :labels="history.map(h => formatCents(h.balance_cents))"
              :line-width="2"
              :model-value="history.map(h => h.balance_cents / 100)"
              padding="24"
              show-labels
              smooth
            />

            <div class="d-flex justify-space-between text-body-small text-medium-emphasis mt-2">
              <span>{{ monthLabel(history[0]!.month) }}</span>
              <span>{{ monthLabel(history.at(-1)!.month) }}</span>
            </div>
          </template>

          <p v-else class="text-medium-emphasis">Zu wenig Verlauf für ein Diagramm.</p>

          <v-table class="mt-4" density="compact">
            <tbody>
              <tr v-for="h in [...history].reverse()" :key="h.month">
                <td>{{ monthLabel(h.month) }}</td>
                <td class="text-end">{{ formatCents(h.balance_cents) }}</td>
              </tr>
            </tbody>
          </v-table>
        </v-card-text>

        <v-card-actions><v-spacer /><v-btn @click="historyOpen = false">Schließen</v-btn></v-card-actions>
      </v-card>
    </v-dialog>

    <FormDialog v-model="open" :max-width="560" :on-submit="save" :title="draft.id ? 'Konto bearbeiten' : 'Konto anlegen'">
      <div class="form-grid">
        <v-text-field v-model="draft.name" class="full" label="Name" :rules="[required]" />
        <v-select v-model="draft.kind" :items="KINDS" label="Art" />
        <v-switch v-model="draft.active" hide-details label="Aktiv" />

        <v-text-field
          v-model="draft.opening"
          hint="Kontostand zum Stichtag, Cent-genau"
          inputmode="decimal"
          label="Anfangsbestand (€)"
          persistent-hint
          :rules="[amount]"
        />

        <v-date-input v-model="draft.date" label="Stichtag" :rules="[(v: Date | null) => !!v || 'Bitte ein Datum']" />

        <v-textarea
          v-model="draft.note"
          auto-grow
          class="full"
          label="Notiz"
          rows="1"
        />

        <!-- the creditor data of the direct debits collected onto this account (#53; before: tab "SEPA-Einstellungen") -->
        <template v-if="draft.kind === 'bank'">
          <div class="form-section-title full">Lastschriften (SEPA)</div>

          <v-switch
            v-model="draft.sepa"
            class="full"
            color="primary"
            data-test="sepa-switch"
            hide-details
            label="Lastschriften auf dieses Konto einziehen"
          />

          <template v-if="draft.sepa">
            <v-text-field
              v-model="draft.creditor_name"
              class="full"
              hint="Wie bei der Bank hinterlegt"
              label="Zahlungsempfänger"
              persistent-hint
              :rules="[required]"
            />

            <v-text-field
              v-model="draft.creditor_iban"
              class="full"
              label="IBAN"
              :rules="[required, (v: string) => ibanValid(v) || 'Keine gültige IBAN']"
            />

            <v-text-field
              v-model="draft.creditor_bic"
              label="BIC"
              :rules="[required, (v: string) => BIC.test(clean(v)) || 'Keine gültige BIC']"
            />

            <v-text-field
              v-model="draft.creditor_id"
              hint="z. B. DE98ZZZ09999999999"
              label="Gläubiger-ID"
              persistent-hint
              :rules="[required, (v: string) => CREDITOR_ID.test(clean(v)) || 'Ungültig']"
            />

            <p class="full text-body-small text-medium-emphasis">
              Sie stehen auf jeder Lastschrift-Datei, die auf dieses Konto einzieht. Die Bankdaten der Mitglieder stehen auf deren Seite unter „Bankverbindung“.
            </p>
          </template>
        </template>
      </div>
    </FormDialog>
  </v-card>
</template>

<script lang="ts" setup>
  import type { LedgerAccount } from '@/types/db'
  // Accounts and cash boxes (ledger_accounts): bank or cash, opening balance on a key date, active or not; a bank account can carry the
  // creditor data of the direct debits collected onto it (#53).
  import { format, parseISO } from 'date-fns'
  import { de } from 'date-fns/locale'
  import { computed, onMounted, reactive, ref } from 'vue'
  import FormDialog from '@/components/FormDialog.vue'
  import { useNotify } from '@/composables/notify'
  import { describeError, supabase } from '@/plugins/supabase'
  import { useSessionStore } from '@/stores/session'
  import { ibanValid } from '@/utils/fees'
  import { dateToIso, formatDate, isoToDate } from '@/utils/format'
  import { centsToInput, formatCents, parseCents } from '@/utils/money'

  const session = useSessionStore()
  const notify = useNotify()
  const canWrite = computed(() => session.can('ledger.write'))
  const KINDS = [{ title: 'Bankkonto', value: 'bank' }, { title: 'Barkasse', value: 'bar' }]
  const headers = [
    { title: 'Name', key: 'name' },
    { title: 'Art', key: 'kind' },
    { title: 'Anfangsbestand', key: 'opening_cents', align: 'end' as const },
    { title: 'Kontostand', key: 'balance', sortable: false, align: 'end' as const },
    { title: 'Stichtag', key: 'opening_date' },
    { title: '', key: 'actions', sortable: false, align: 'end' as const },
  ]
  const required = (v: string) => !!v?.trim() || 'Bitte ausfüllen'
  const BIC = /^[A-Z]{6}[A-Z0-9]{2}([A-Z0-9]{3})?$/
  const CREDITOR_ID = /^[A-Z]{2}\d{2}[A-Z0-9]{3}[A-Z0-9+]{1,28}$/
  const clean = (v: string) => (v ?? '').replace(/\s+/g, '').toUpperCase()
  const amount = (v: string) => parseCents(v) !== null || 'Bitte einen Betrag wie 12,50 eingeben'

  const items = ref<LedgerAccount[]>([])
  const balances = ref(new Map<string, number>())
  const historyOpen = ref(false)
  const historyLoading = ref(false)
  const historyTitle = ref('')
  const history = ref<Array<{ month: string, balance_cents: number }>>([])
  const monthLabel = (iso: string) => format(parseISO(iso), 'MMMM yyyy', { locale: de })

  async function showHistory (a: LedgerAccount) {
    historyTitle.value = a.name
    history.value = []
    historyOpen.value = true
    historyLoading.value = true
    const { data } = await supabase.rpc('ledger_account_history', { org: session.org!.id, account: a.id })
    history.value = ((data ?? []) as Array<{ month: string, balance_cents: number }>).map(h => ({ month: h.month, balance_cents: Number(h.balance_cents) }))
    historyLoading.value = false
  }
  const loading = ref(true)
  const showInactive = ref(false)
  const shown = computed(() => items.value.filter(a => showInactive.value || a.active))
  const open = ref(false)
  const blank = { sepa: false, creditor_name: '', creditor_iban: '', creditor_bic: '', creditor_id: '' }
  const draft = reactive({ id: '', name: '', kind: 'bank', active: true, opening: '0,00', date: new Date() as Date | null, note: '', ...blank })

  async function load () {
    const { data } = await supabase.from('ledger_accounts').select('*').eq('organization_id', session.org!.id).order('sort').order('name')
    items.value = (data ?? []) as LedgerAccount[]
    const b = await supabase.rpc('ledger_account_balances', { org: session.org!.id })
    balances.value = new Map(((b.data ?? []) as Array<{ account_id: string, balance_cents: number }>).map(r => [r.account_id, Number(r.balance_cents)]))
    loading.value = false
  }
  onMounted(load)

  function edit (a: LedgerAccount | null) {
    Object.assign(draft, a
      ? {
        id: a.id, name: a.name, kind: a.kind, active: a.active, opening: centsToInput(a.opening_cents), date: isoToDate(a.opening_date), note: a.note,
        sepa: !!a.creditor_id, creditor_name: a.creditor_name, creditor_iban: a.creditor_iban, creditor_bic: a.creditor_bic, creditor_id: a.creditor_id,
      }
      : { id: '', name: '', kind: 'bank', active: true, opening: '0,00', date: new Date(), note: '', ...blank })
    open.value = true
  }

  async function save () {
    const row = {
      organization_id: session.org!.id, name: draft.name.trim(), kind: draft.kind, active: draft.active,
      opening_cents: parseCents(draft.opening)!, opening_date: dateToIso(draft.date), note: draft.note.trim(),
      ...(draft.kind === 'bank' && draft.sepa
        ? { creditor_name: draft.creditor_name.trim(), creditor_iban: clean(draft.creditor_iban), creditor_bic: clean(draft.creditor_bic), creditor_id: clean(draft.creditor_id) }
        : { creditor_name: '', creditor_iban: '', creditor_bic: '', creditor_id: '' }),
    }
    const { error } = draft.id
      ? await supabase.from('ledger_accounts').update(row).eq('id', draft.id)
      : await supabase.from('ledger_accounts').insert(row)
    if (error) {
      notify.error(error.code === '23505' ? 'Ein Konto mit diesem Namen gibt es schon' : describeError(error))
      return false
    }
    notify.success('Gespeichert')
    await load()
    return true
  }
</script>
