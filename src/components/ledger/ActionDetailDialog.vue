<template>
  <v-dialog v-model="open" max-width="760" scrollable>
    <v-card v-if="action" data-test="action-detail" rounded="lg">
      <v-card-item :subtitle="period" :title="action.name">
        <template #append>
          <v-btn aria-label="Schließen" icon="mdi-close" variant="text" @click="open = false" />
        </template>
      </v-card-item>

      <v-card-text>
        <v-progress-linear v-if="loading" indeterminate />

        <template v-else>
          <div class="sums mb-4" data-test="action-sums">
            <div><span class="text-medium-emphasis">Einnahmen</span><strong class="text-success">{{ formatCents(sums.income) }}</strong></div>
            <div><span class="text-medium-emphasis">Ausgaben</span><strong class="text-error">{{ formatCents(sums.expense) }}</strong></div>
            <div><span class="text-medium-emphasis">Saldo</span><strong>{{ formatCents(sums.income - sums.expense) }}</strong></div>

            <div v-if="action.budget_cents !== null">
              <span class="text-medium-emphasis">Budget {{ formatCents(action.budget_cents) }}</span>

              <strong :class="s.overBudget! > 0 ? 'text-error' : 'text-success'">
                {{ s.overBudget! > 0 ? `${formatCents(s.overBudget!)} drüber` : `${formatCents(-s.overBudget!)} übrig` }}
              </strong>
            </div>
          </div>

          <v-table v-if="breakdown.length > 0" class="mb-4" density="compact">
            <thead>
              <tr><th>Überkategorie</th><th class="text-end">Einnahmen</th><th class="text-end">Ausgaben</th></tr>
            </thead>

            <tbody>
              <tr v-for="b in breakdown" :key="b.category_id ?? 'none'">
                <td>{{ categoryName(b.category_id) }}</td>
                <td class="text-end">{{ b.income_cents ? formatCents(b.income_cents) : '–' }}</td>
                <td class="text-end">{{ b.expense_cents ? formatCents(b.expense_cents) : '–' }}</td>
              </tr>
            </tbody>
          </v-table>

          <p v-else class="text-medium-emphasis mb-4">Noch keine gebuchten Einnahmen oder Ausgaben.</p>

          <div class="text-title-medium mb-2">Fahrtenabrechnung</div>

          <v-form :readonly="!canWrite">
            <div class="form-grid">
              <v-text-field
                v-model.number="draft.participants"
                data-test="participants"
                :hint="registered ? `${registered} Anmeldungen zum Termin` : ''"
                label="Anzahl Teilnehmende"
                min="0"
                persistent-hint
                type="number"
              >
                <template v-if="canWrite && registered" #append-inner>
                  <v-btn
                    size="x-small"
                    variant="text"
                    @click="draft.participants = registered"
                  >Übernehmen</v-btn>
                </template>
              </v-text-field>

              <v-text-field
                v-model.number="draft.km"
                data-test="km"
                label="Gefahrene Kilometer"
                min="0"
                type="number"
              />

              <v-text-field
                v-model="draft.rate"
                hint="Kilometergeld je Kilometer"
                inputmode="decimal"
                label="Satz (€/km)"
                persistent-hint
              />
            </div>
          </v-form>

          <div class="sums mt-4" data-test="settlement">
            <div><span class="text-medium-emphasis">Kilometergeld (noch nicht gebucht)</span><strong>{{ formatCents(s.mileage) }}</strong></div>
            <div><span class="text-medium-emphasis">Kosten insgesamt</span><strong>{{ formatCents(s.cost) }}</strong></div>
            <div><span class="text-medium-emphasis">Noch nicht gedeckt</span><strong>{{ formatCents(s.uncovered) }}</strong></div>
            <div><span class="text-medium-emphasis">Kosten je Person</span><strong data-test="per-head">{{ s.perParticipant === null ? '–' : formatCents(s.perParticipant) }}</strong></div>
            <div><span class="text-medium-emphasis">Empfohlener Teilnahmebeitrag</span><strong class="text-primary" data-test="recommended">{{ s.recommendedFee === null ? '–' : formatCents(s.recommendedFee) }}</strong></div>
          </div>

          <p class="text-body-small text-medium-emphasis mt-2">
            Der Beitrag deckt die Kosten (Ausgaben plus Kilometergeld), aufgerundet auf volle Euro. Schon gebuchte Einnahmen und Zuschüsse sind darin nicht abgezogen.
          </p>
        </template>
      </v-card-text>

      <v-card-actions class="px-4 pb-4">
        <v-btn prepend-icon="mdi-format-list-bulleted" variant="text" @click="showBookings">Buchungen anzeigen</v-btn>

        <v-menu>
          <template #activator="{ props: menu }">
            <v-btn
              v-bind="menu"
              data-test="export-receipts"
              :loading="exporting"
              prepend-icon="mdi-folder-zip-outline"
              variant="text"
            >Belege exportieren</v-btn>
          </template>

          <v-list density="compact">
            <v-list-item data-test="export-pdf" subtitle="Deckblatt und alle Belege in einer Datei" title="Sammel-PDF" @click="exportReceipts('pdf')" />
            <v-list-item data-test="export-zip" subtitle="Die Dateien nach Beleg-Nr. und die Buchungsliste" title="ZIP" @click="exportReceipts('zip')" />
          </v-list>
        </v-menu>

        <v-spacer />

        <v-btn
          v-if="canWrite"
          color="primary"
          data-test="save-settlement"
          :loading="saving"
          variant="flat"
          @click="save"
        >Speichern</v-btn>
      </v-card-actions>
    </v-card>
  </v-dialog>
</template>

<script lang="ts" setup>
  import type { LedgerAction } from '@/types/db'
  // One action or trip: sums, breakdown by category and the trip settlement (participants, kilometres, recommended fee).
  import { computed, reactive, ref } from 'vue'
  import { useRouter } from 'vue-router'
  import { useNotify } from '@/composables/notify'
  import { describeError, supabase } from '@/plugins/supabase'
  import { useSessionStore } from '@/stores/session'
  import { apiDownload, ApiError } from '@/utils/api'
  import { formatDate } from '@/utils/format'
  import { settlement } from '@/utils/ledgerActions'
  import { centsToInput, formatCents, parseCents } from '@/utils/money'

  interface Breakdown { category_id: string | null, income_cents: number, expense_cents: number }

  const props = defineProps<{ categories: Array<{ id: string, name: string }> }>()
  const emit = defineEmits<{ saved: [] }>()
  const session = useSessionStore()
  const notify = useNotify()
  const router = useRouter()
  const open = ref(false)
  const loading = ref(false)
  const saving = ref(false)
  const action = ref<LedgerAction | null>(null)
  const sums = reactive({ income: 0, expense: 0 })
  const breakdown = ref<Breakdown[]>([])
  const registered = ref(0)
  const draft = reactive({ participants: null as number | null, km: null as number | null, rate: '0,30' })
  const canWrite = computed(() => session.can('ledger.write'))
  const s = computed(() => settlement(sums, {
    participants: draft.participants || null, km: draft.km || null, rateCents: parseCents(draft.rate) ?? 0, budget: action.value?.budget_cents ?? null,
  }))
  const period = computed(() => {
    const a = action.value
    if (!a?.starts_on) {
      return ''
    }
    return a.ends_on && a.ends_on !== a.starts_on ? `${formatDate(a.starts_on)} – ${formatDate(a.ends_on)}` : formatDate(a.starts_on)
  })
  const categoryName = (id: string | null) => props.categories.find(c => c.id === id)?.name ?? 'Ohne Kategorie'

  async function show (a: LedgerAction) {
    action.value = a
    Object.assign(draft, { participants: a.participants, km: a.km, rate: centsToInput(a.km_rate_cents) })
    open.value = true
    loading.value = true
    const org = session.org!.id
    const [b, r] = await Promise.all([
      supabase.rpc('ledger_action_breakdown', { org, action: a.id }),
      supabase.rpc('ledger_action_registrations', { org, action: a.id }),
    ])
    breakdown.value = ((b.data ?? []) as Breakdown[]).map(x => ({ category_id: x.category_id, income_cents: Number(x.income_cents), expense_cents: Number(x.expense_cents) }))
    sums.income = breakdown.value.reduce((n, x) => n + x.income_cents, 0)
    sums.expense = breakdown.value.reduce((n, x) => n + x.expense_cents, 0)
    registered.value = Number(r.data ?? 0)
    loading.value = false
  }
  defineExpose({ show })

  async function save () {
    saving.value = true
    const { error } = await supabase.from('ledger_actions').update({
      participants: draft.participants || null, km: draft.km || null, km_rate_cents: parseCents(draft.rate) ?? 0,
    }).eq('id', action.value!.id)
    saving.value = false
    if (error) {
      notify.error(describeError(error))
      return
    }
    notify.success('Gespeichert')
    emit('saved')
  }

  const exporting = ref(false)
  async function exportReceipts (format: 'pdf' | 'zip') {
    exporting.value = true
    try {
      await apiDownload(`/ledger/actions/${action.value!.id}/export?format=${format}`, `Belege.${format}`)
    } catch (error) {
      notify.error(error instanceof ApiError ? error.message : 'Der Export ist fehlgeschlagen.')
    } finally {
      exporting.value = false
    }
  }

  function showBookings () {
    open.value = false
    router.push({ query: { tab: 'entries', action: action.value!.id } })
  }
</script>

<style scoped>
.sums {
  display: flex;
  flex-wrap: wrap;
  gap: 8px 28px;
}

.sums div {
  display: flex;
  flex-direction: column;
}
</style>
