<template>
  <FormDialog
    v-model="open"
    :max-width="760"
    :on-submit="book"
    submit-text="Buchen"
    :title="draft.id ? 'Entwurf bearbeiten' : 'Neue Buchung'"
  >
    <div class="form-grid">
      <v-btn-toggle
        v-model="draft.direction"
        class="full"
        color="primary"
        mandatory
        variant="outlined"
      >
        <v-btn value="out">Ausgabe</v-btn>
        <v-btn value="in">Einnahme</v-btn>
      </v-btn-toggle>

      <v-date-input v-model="draft.date" label="Datum" :rules="[(v: Date | null) => !!v || 'Bitte ein Datum']" />

      <v-select
        v-model="draft.account_id"
        data-test="entry-account"
        item-title="name"
        item-value="id"
        :items="accounts"
        label="Konto"
        :rules="[(v: string) => !!v || 'Bitte ein Konto']"
      />

      <v-text-field
        v-model="draft.amount"
        data-test="entry-amount"
        inputmode="decimal"
        label="Betrag (€)"
        :rules="[(v: string) => (parseCents(v) ?? 0) > 0 || 'Bitte einen Betrag über 0 eingeben']"
      />

      <v-text-field
        v-model="draft.text"
        class="full"
        data-test="entry-text"
        label="Buchungstext"
        :rules="[(v: string) => !!v?.trim() || 'Bitte ausfüllen']"
      />

      <v-alert
        v-if="approvalNeeded"
        class="full"
        data-test="approval-hint"
        density="compact"
        type="info"
        variant="tonal"
      >
        Ab {{ formatCents(limit!) }} braucht eine Buchung die Freigabe einer zweiten Person aus der Stammesführung. „Buchen“ legt sie zur Freigabe vor.
      </v-alert>

      <div class="form-section-title full">Zuordnung</div>

      <template v-for="(s, i) in draft.splits" :key="i">
        <div class="full split-row">
          <v-select
            v-model="s.category_id"
            clearable
            density="compact"
            hide-details
            item-title="name"
            item-value="id"
            :items="categories"
            label="Kategorie"
          />

          <v-select
            v-model="s.action_id"
            clearable
            data-test="split-action"
            density="compact"
            hide-details
            item-title="name"
            item-value="id"
            :items="actions"
            label="Aktion / Fahrt"
          />

          <v-select
            v-model="s.group_id"
            clearable
            density="compact"
            hide-details
            item-title="name"
            item-value="id"
            :items="groups"
            label="Stufe / Gruppe"
          />

          <v-text-field
            v-if="draft.splits.length > 1"
            v-model="s.amount"
            density="compact"
            hide-details
            inputmode="decimal"
            label="Teilbetrag (€)"
          />

          <v-btn
            v-if="draft.splits.length > 1"
            aria-label="Teilbetrag entfernen"
            icon="mdi-close"
            size="small"
            variant="text"
            @click="draft.splits.splice(i, 1)"
          />
        </div>
      </template>

      <div class="full d-flex align-center ga-3">
        <v-btn prepend-icon="mdi-call-split" size="small" variant="tonal" @click="addSplit">Aufteilen</v-btn>

        <span v-if="draft.splits.length > 1" :class="left === 0 ? 'text-success' : 'text-error'">
          {{ left === 0 ? 'Die Teilbeträge ergeben den Gesamtbetrag' : `Noch ${formatCents(left)} zu verteilen` }}
        </span>
      </div>
    </div>

    <template #actions-start>
      <v-btn variant="text" @click="saveDraft">Als Entwurf speichern</v-btn>
    </template>
  </FormDialog>
</template>

<script lang="ts" setup>
  import type { LedgerAccount, LedgerAction, LedgerCategory, LedgerEntry } from '@/types/db'
  // A booking: income or expense, account, date, text and the split of the amount over categories, actions and groups.
  // Saved as a draft, or booked right away (receipt number); a likely duplicate is asked about first.
  import { computed, reactive, ref } from 'vue'
  import FormDialog from '@/components/FormDialog.vue'
  import { confirm } from '@/composables/confirm'
  import { useNotify } from '@/composables/notify'
  import { describeError, supabase } from '@/plugins/supabase'
  import { useSessionStore } from '@/stores/session'
  import { dateToIso, isoToDate } from '@/utils/format'
  import { approvalLimitCents, needsApproval, remainingCents } from '@/utils/ledger'
  import { centsToInput, formatCents, parseCents } from '@/utils/money'

  defineProps<{
    accounts: LedgerAccount[]
    categories: LedgerCategory[]
    actions: LedgerAction[]
    groups: { id: string, name: string }[]
  }>()
  const emit = defineEmits<{ saved: [] }>()

  interface Part { category_id: string | null, action_id: string | null, group_id: string | null, amount: string }
  const session = useSessionStore()
  const notify = useNotify()
  const open = ref(false)
  const part = (): Part => ({ category_id: null, action_id: null, group_id: null, amount: '' })
  const draft = reactive({ id: '', direction: 'out', date: new Date() as Date | null, account_id: '', amount: '', text: '', splits: [part()] })

  const total = computed(() => parseCents(draft.amount) ?? 0)
  const limit = computed(() => approvalLimitCents(session.org?.settings))
  const approvalNeeded = computed(() => needsApproval(limit.value, total.value))
  const left = computed(() => remainingCents(total.value, draft.splits.map(s => parseCents(s.amount))))

  function addSplit () {
    if (draft.splits.length === 1) {
      draft.splits[0]!.amount = draft.amount
    }
    draft.splits.push(part())
  }

  function show (e: LedgerEntry | null, accountId = '') {
    const splits = (e?.ledger_splits ?? []).map(s => ({ category_id: s.category_id, action_id: s.action_id, group_id: s.group_id, amount: centsToInput(s.amount_cents) }))
    Object.assign(draft, {
      id: e?.id ?? '', direction: e?.direction ?? 'out', date: e ? isoToDate(e.entry_date) : new Date(), account_id: e?.account_id ?? accountId,
      amount: e ? centsToInput(e.amount_cents) : '', text: e?.text ?? '', splits: splits.length > 0 ? splits : [part()],
    })
    if (draft.splits.length === 1) {
      draft.splits[0]!.amount = ''
    }
    open.value = true
  }
  defineExpose({ show })

  function payload () {
    const single = draft.splits.length === 1
    return {
      id: draft.id || undefined, organization_id: session.org!.id, account_id: draft.account_id, entry_date: dateToIso(draft.date),
      direction: draft.direction, amount_cents: total.value, text: draft.text.trim(),
      splits: draft.splits.map(s => ({
        category_id: s.category_id, action_id: s.action_id, group_id: s.group_id, amount_cents: single ? total.value : (parseCents(s.amount) ?? 0),
      })),
    }
  }

  async function duplicate (): Promise<boolean> {
    const { data } = await supabase.rpc('ledger_find_duplicates', {
      org: session.org!.id, on_date: dateToIso(draft.date), cents: total.value, note: draft.text, except_id: draft.id || null,
    })
    if (!data || data.length === 0) {
      return false
    }
    return !(await confirm({ title: 'Mögliche Dublette', text: 'Es gibt schon eine Buchung mit gleichem Datum, Betrag und Text. Trotzdem speichern?', action: 'Trotzdem speichern' }))
  }

  async function send (book: boolean) {
    if (await duplicate()) {
      return false
    }
    const { data, error } = await supabase.rpc('save_ledger_entry', { p: payload(), book })
    if (error) {
      notify.error(describeError(error))
      return false
    }
    notify.success(book ? (data?.status === 'pending' ? 'Zur Freigabe vorgelegt' : 'Gebucht') : 'Entwurf gespeichert')
    emit('saved')
    return true
  }

  function book () {
    if (draft.splits.length > 1 && left.value !== 0) {
      notify.error('Die Teilbeträge ergeben nicht den Gesamtbetrag')
      return false
    }
    return send(true)
  }

  async function saveDraft () {
    if (!draft.account_id || !draft.text.trim() || total.value <= 0) {
      notify.error('Für den Entwurf: Konto, Betrag und Text')
      return
    }
    if (await send(false)) {
      open.value = false
    }
  }
</script>

<style scoped>
.split-row {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr)) minmax(0, 0.8fr) auto;
  gap: 8px;
  align-items: center;
}

@media (max-width: 700px) {
  .split-row {
    grid-template-columns: 1fr 1fr;
  }
}
</style>
