<template>
  <v-dialog
    v-model="open"
    :fullscreen="xs"
    max-width="1000"
    scrollable
  >
    <v-card :rounded="xs ? 0 : 'lg'">
      <v-card-item class="pt-5 px-6">
        <v-card-title class="text-headline-small">Zahlungen: {{ event.title }}</v-card-title>

        <v-card-subtitle class="text-wrap">
          {{ formatEuro(fee) }} pro Person · {{ summary.paid }} von {{ summary.count }} bezahlt
        </v-card-subtitle>

        <template #append>
          <v-btn aria-label="Schließen" icon="mdi-close" variant="text" @click="open = false" />
        </template>
      </v-card-item>

      <v-card-text class="px-6 pt-2">
        <div class="d-flex flex-wrap ga-2 mb-4" data-test="payment-summary">
          <v-chip prepend-icon="mdi-cash-multiple" variant="tonal">Erwartet {{ formatEuro(summary.expected) }}</v-chip>
          <v-chip color="success" prepend-icon="mdi-cash-check" variant="tonal">Eingegangen {{ formatEuro(summary.received) }}</v-chip>

          <v-chip
            :color="summary.open > 0 ? 'warning' : undefined"
            prepend-icon="mdi-cash-clock"
            variant="tonal"
          >Offen {{ formatEuro(summary.missing) }} ({{ summary.open }})</v-chip>
        </div>

        <!-- several at once -->
        <v-sheet
          v-if="manager && picked.length > 0"
          class="d-flex flex-wrap align-center ga-3 pa-3 mb-4"
          color="surface-variant"
          data-test="payment-bulk"
          rounded="lg"
        >
          <span class="text-title-small">{{ picked.length }} ausgewählt</span>

          <v-select
            v-model="bulk.method"
            density="compact"
            hide-details
            :items="PAYMENT_ITEMS"
            label="Art"
            style="max-width: 180px;"
          />

          <v-date-input
            v-model="bulk.date"
            density="compact"
            hide-details
            label="Datum"
            style="max-width: 190px;"
          />

          <v-btn color="primary" :disabled="!bulk.method || !bulk.date" variant="flat" @click="markPaid">Als bezahlt eintragen</v-btn>
          <v-btn variant="text" @click="markOpen">Als offen eintragen</v-btn>
        </v-sheet>

        <div v-if="owing.length === 0" class="text-medium-emphasis py-4">Noch niemand angemeldet.</div>

        <template v-else>
          <div class="pay-row pay-head text-label-medium text-medium-emphasis">
            <div>
              <v-checkbox-btn
                v-if="manager"
                aria-label="Alle auswählen"
                density="compact"
                :indeterminate="picked.length > 0 && picked.length < owing.length"
                :model-value="picked.length === owing.length"
                @update:model-value="pickAll(!!$event)"
              />
            </div>

            <span>Name</span>
            <span>Bezahlt</span>
            <span>Art</span>
            <span>Datum</span>
            <span>Notiz</span>
          </div>

          <div
            v-for="r in owing"
            :key="r.id"
            class="pay-row"
            :data-test="`payment-${r.first_name}-${r.last_name}`"
          >
            <div>
              <v-checkbox-btn
                v-if="manager"
                :aria-label="`${r.first_name} auswählen`"
                density="compact"
                :model-value="picked.includes(r.id)"
                @update:model-value="pick(r.id, !!$event)"
              />
            </div>

            <span class="font-weight-medium">{{ r.first_name }} {{ r.last_name }}</span>

            <div>
              <v-checkbox-btn
                :aria-label="`${r.first_name}: bezahlt`"
                :disabled="!manager"
                :model-value="r.paid"
                @update:model-value="setPaid(r, !!$event)"
              />
            </div>

            <v-select
              :aria-label="`${r.first_name}: Art der Zahlung`"
              clearable
              density="compact"
              :disabled="!manager || !r.paid"
              hide-details
              :items="PAYMENT_ITEMS"
              :model-value="r.payment_method"
              placeholder="Art"
              @update:model-value="save([r.id], { payment_method: ($event ?? null) as PaymentMethod | null })"
            />

            <v-date-input
              :aria-label="`${r.first_name}: bezahlt am`"
              density="compact"
              :disabled="!manager || !r.paid"
              hide-details
              :model-value="isoToDate(r.paid_on)"
              @update:model-value="setDate(r, $event)"
            />

            <v-text-field
              :aria-label="`${r.first_name}: Notiz`"
              density="compact"
              :disabled="!manager"
              hide-details
              :model-value="r.payment_note"
              placeholder="Notiz"
              @blur="saveNote(r, $event)"
            />
          </div>
        </template>
      </v-card-text>

      <v-divider />

      <v-card-actions class="px-6 py-3">
        <v-btn prepend-icon="mdi-file-delimited-outline" variant="text" @click="exportCsv">CSV</v-btn>
        <v-spacer />
        <v-btn variant="text" @click="open = false">Schließen</v-btn>
      </v-card-actions>
    </v-card>
  </v-dialog>
</template>

<script lang="ts" setup>
  // The payments of an event with a fee: one row per registered person with paid / method (direct debit, transfer, cash) / date / note,
  // and the sums. Rows are edited in place (saved at once); several can be marked at once. The list belongs to EventRegistrations.
  import type { Event, PaymentMethod } from '@/types/db'
  import type { RegistrationRow } from '@/utils/registrations'
  import { format } from 'date-fns'
  import { computed, reactive, ref, watch } from 'vue'
  import { useDisplay } from 'vuetify'
  import { useNotify } from '@/composables/notify'
  import { describeError, supabase } from '@/plugins/supabase'
  import { download, toCsv } from '@/utils/csv'
  import { dateToIso, formatEuro, isoToDate } from '@/utils/format'
  import { PAYMENT_ITEMS, PAYMENT_LABELS, paymentLine, paymentSummary } from '@/utils/payments'

  const props = defineProps<{ event: Pick<Event, 'id' | 'title' | 'registration_fee'>, rows: RegistrationRow[], manager: boolean }>()
  const open = defineModel<boolean>({ required: true })

  const notify = useNotify()
  const { xs } = useDisplay()
  const picked = ref<string[]>([])
  const bulk = reactive({ method: 'transfer' as PaymentMethod | null, date: null as Date | null })

  const fee = computed(() => Number(props.event.registration_fee ?? 0))
  const owing = computed(() => props.rows.filter(r => r.status === 'registered'))
  const summary = computed(() => paymentSummary(props.rows, fee.value))
  const today = () => format(new Date(), 'yyyy-MM-dd')

  watch(open, isOpen => {
    if (isOpen) {
      picked.value = []
      bulk.date = new Date()
    }
  })

  function pick (id: string, on: boolean) {
    picked.value = on ? [...picked.value, id] : picked.value.filter(x => x !== id)
  }
  function pickAll (on: boolean) {
    picked.value = on ? owing.value.map(r => r.id) : []
  }

  type Change = Partial<Pick<RegistrationRow, 'paid' | 'payment_method' | 'paid_on' | 'payment_note'>>

  async function save (ids: string[], change: Change, message?: string): Promise<boolean> {
    const { error } = await supabase.from('event_registrations').update(change).in('id', ids)
    if (error) {
      notify.error(describeError(error))
      return false
    }
    for (const r of props.rows.filter(r => ids.includes(r.id))) {
      Object.assign(r, change)
      // the database clears method and date of an open registration
      if (change.paid === false) {
        r.payment_method = null
        r.paid_on = null
      }
    }
    if (message) {
      notify.success(message)
    }
    return true
  }

  function setPaid (r: RegistrationRow, paid: boolean) {
    return save([r.id], paid ? { paid, paid_on: r.paid_on ?? today() } : { paid }, `${r.first_name}: ${paid ? 'bezahlt' : 'offen'}`)
  }
  const setDate = (r: RegistrationRow, value: Date | null) => value ? save([r.id], { paid_on: dateToIso(value) }) : undefined
  function saveNote (r: RegistrationRow, event: FocusEvent) {
    const value = (event.target as HTMLInputElement).value.trim()
    return value === r.payment_note ? undefined : save([r.id], { payment_note: value })
  }

  async function markPaid () {
    const ids = picked.value
    if (await save(ids, { paid: true, payment_method: bulk.method, paid_on: dateToIso(bulk.date) }, `${ids.length} als bezahlt eingetragen`)) {
      picked.value = []
    }
  }

  async function markOpen () {
    const ids = picked.value
    if (await save(ids, { paid: false }, `${ids.length} als offen eingetragen`)) {
      picked.value = []
    }
  }

  function exportCsv () {
    download(
      `zahlungen-${props.event.title}.csv`,
      toCsv(
        ['Name', 'Betrag', 'Stand', 'Art', 'Bezahlt am', 'Notiz'],
        owing.value.map(r => [
          `${r.first_name} ${r.last_name}`, fee.value.toFixed(2).replace('.', ','), paymentLine(r),
          r.payment_method ? PAYMENT_LABELS[r.payment_method] : '', r.paid_on ?? '', r.payment_note,
        ]),
      ),
    )
  }
</script>

<style scoped>
  .pay-row {
    display: grid;
    grid-template-columns: 36px minmax(110px, 1.2fr) 56px minmax(130px, 1fr) minmax(150px, 1fr) minmax(110px, 1.2fr);
    align-items: center;
    gap: 8px;
    min-width: 0;
    padding: 6px 0;
    border-bottom: 1px solid rgb(var(--v-theme-outline-variant, 128 128 128) / 0.4);
  }

  .pay-head {
    position: sticky;
    top: 0;
    z-index: 1;
    background: rgb(var(--v-theme-surface));
  }

  @media (max-width: 600px) {
    .pay-head {
      display: none;
    }

    .pay-row {
      grid-template-columns: 36px 1fr 48px;
    }

    .pay-row > :nth-child(n + 4) {
      grid-column: 2 / 4;
    }
  }
</style>
