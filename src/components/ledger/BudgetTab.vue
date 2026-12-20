<template>
  <v-card variant="flat">
    <div class="pa-4 d-flex flex-wrap align-center ga-3">
      <v-select
        v-model="year"
        class="year-select"
        data-test="budget-year"
        density="compact"
        hide-details
        :items="years"
        label="Jahr"
      />

      <v-chip v-if="closed" prepend-icon="mdi-lock-outline" size="small" variant="tonal">Jahr abgeschlossen: der Plan ist gesperrt</v-chip>
      <v-spacer />

      <template v-if="canWrite && !closed">
        <v-btn
          data-test="copy-budget"
          prepend-icon="mdi-content-copy"
          variant="tonal"
          @click="copyPrevious"
        >Plan {{ year - 1 }} übernehmen</v-btn>

        <v-btn
          color="primary"
          data-test="new-line"
          prepend-icon="mdi-plus"
          variant="flat"
          @click="edit(null)"
        >Planposition</v-btn>
      </template>
    </div>

    <div class="px-4 pb-4 totals" data-test="budget-totals">
      <div><span class="text-medium-emphasis">Einnahmen Soll / Ist</span><strong>{{ formatCents(totals.plannedIn) }} / {{ formatCents(totals.actualIn) }}</strong></div>
      <div><span class="text-medium-emphasis">Ausgaben Soll / Ist</span><strong>{{ formatCents(totals.plannedOut) }} / {{ formatCents(totals.actualOut) }}</strong></div>

      <div>
        <span class="text-medium-emphasis">Geplantes Ergebnis → bisher</span>
        <strong>{{ formatCents(totals.plannedIn - totals.plannedOut) }} → {{ formatCents(totals.actualIn - totals.actualOut) }}</strong>
      </div>
    </div>

    <v-data-table
      density="comfortable"
      :headers="headers"
      :items="rows"
      :loading="loading"
      loading-text="Lädt …"
      no-data-text="Noch kein Plan und keine Buchungen in diesem Jahr"
    >
      <template #[`item.category`]="{ item }">
        <v-icon class="mr-1" :icon="item.direction === 'in' ? 'mdi-arrow-down-bold-outline' : 'mdi-arrow-up-bold-outline'" size="small" />
        {{ categoryName(item.category_id) }}
        <v-chip v-if="item.group_id" class="ml-2" size="x-small" variant="tonal">{{ groupName(item.group_id) }}</v-chip>
        <v-chip v-if="!item.line" class="ml-2" size="x-small" variant="tonal">nicht geplant</v-chip>
      </template>

      <template #[`item.planned`]="{ item }">{{ item.line ? formatCents(item.planned) : '–' }}</template>
      <template #[`item.actual`]="{ item }">{{ formatCents(item.actual) }}</template>

      <template #[`item.delta`]="{ item }">
        <span :class="item.delta < 0 ? 'text-error' : 'text-success'">{{ formatCents(item.delta) }}</span>
      </template>

      <template #[`item.progress`]="{ item }">
        <div v-if="item.percent !== null" class="progress">
          <v-progress-linear
            :color="progressColor(item)"
            height="8"
            :model-value="Math.min(item.percent, 100)"
            rounded
          />

          <span class="text-body-small">{{ item.percent }} %</span>
        </div>

        <span v-else class="text-medium-emphasis">–</span>
      </template>

      <template #[`item.previous`]="{ item }">{{ item.previous ? formatCents(item.previous) : '–' }}</template>

      <template #[`item.actions`]="{ item }">
        <v-btn
          v-if="canWrite && !closed && item.line"
          aria-label="Planposition bearbeiten"
          icon="mdi-pencil-outline"
          size="small"
          variant="text"
          @click="edit(item.line)"
        />
      </template>
    </v-data-table>

    <FormDialog v-model="open" :max-width="520" :on-submit="save" :title="draft.id ? 'Planposition bearbeiten' : 'Planposition'">
      <div class="form-grid">
        <v-btn-toggle
          v-model="draft.direction"
          class="full"
          color="primary"
          mandatory
          variant="outlined"
        >
          <v-btn value="out">Ausgaben</v-btn>
          <v-btn value="in">Einnahmen</v-btn>
        </v-btn-toggle>

        <v-select
          v-model="draft.category_id"
          class="full"
          data-test="line-category"
          item-title="name"
          item-value="id"
          :items="categories"
          label="Kategorie"
          :rules="[(v: string) => !!v || 'Bitte eine Kategorie wählen']"
        />

        <v-select
          v-model="draft.group_id"
          class="full"
          clearable
          hint="leer: für die ganze Kategorie"
          item-title="name"
          item-value="id"
          :items="groups"
          label="Stufe / Gruppe"
          persistent-hint
        />

        <v-text-field
          v-model="draft.planned"
          class="full"
          data-test="line-planned"
          inputmode="decimal"
          label="Soll (€)"
          :rules="[(v: string) => parseCents(v) !== null && parseCents(v)! >= 0 || 'Bitte einen Betrag wie 500,00 eingeben']"
        />

        <v-text-field v-model="draft.note" class="full" label="Notiz" />
      </div>

      <template v-if="draft.id" #actions-start>
        <v-btn color="error" variant="text" @click="remove">Löschen</v-btn>
      </template>
    </FormDialog>
  </v-card>
</template>

<script lang="ts" setup>
  import type { LedgerYear } from '@/types/db'
  // The budget of a year: plan lines per category and group against what was booked (rows with a progress bar), last year as a guide.
  import { computed, onMounted, reactive, ref, watch } from 'vue'
  import FormDialog from '@/components/FormDialog.vue'
  import { confirm } from '@/composables/confirm'
  import { useNotify } from '@/composables/notify'
  import { describeError, supabase } from '@/plugins/supabase'
  import { useSessionStore } from '@/stores/session'
  import { type Actual, type BudgetLine, type BudgetRow, budgetRows, budgetTotals } from '@/utils/ledgerBudget'
  import { centsToInput, formatCents, parseCents } from '@/utils/money'

  const session = useSessionStore()
  const notify = useNotify()
  const canWrite = computed(() => session.can('ledger.write'))
  const now = new Date().getFullYear()
  const year = ref(now)
  const years = computed(() => Array.from({ length: 8 }, (_, i) => now + 1 - i))
  const headers = [
    { title: 'Kategorie', key: 'category', sortable: false },
    { title: 'Soll', key: 'planned', align: 'end' as const },
    { title: 'Ist', key: 'actual', align: 'end' as const },
    { title: 'Differenz', key: 'delta', align: 'end' as const },
    { title: 'Erfüllt', key: 'progress', sortable: false },
    { title: 'Vorjahr (Ist)', key: 'previous', align: 'end' as const },
    { title: '', key: 'actions', sortable: false, align: 'end' as const },
  ]
  const lines = ref<BudgetLine[]>([])
  const actuals = ref<Actual[]>([])
  const previous = ref<Actual[]>([])
  const categories = ref<Array<{ id: string, name: string }>>([])
  const groups = ref<Array<{ id: string, name: string }>>([])
  const closed = ref(false)
  const loading = ref(true)
  const open = ref(false)
  const draft = reactive({ id: '', direction: 'out' as 'in' | 'out', category_id: '', group_id: null as string | null, planned: '', note: '' })

  const rows = computed(() => budgetRows(lines.value, actuals.value, previous.value))
  const totals = computed(() => budgetTotals(rows.value))
  const categoryName = (id: string | null) => categories.value.find(c => c.id === id)?.name ?? 'Ohne Kategorie'
  const groupName = (id: string | null) => groups.value.find(g => g.id === id)?.name ?? ''
  // expenses: over the plan is bad; income: reaching the plan is good
  function progressColor (r: BudgetRow) {
    const percent = r.percent ?? 0
    if (r.direction === 'in') {
      return percent >= 100 ? 'success' : 'primary'
    }
    if (percent > 100) {
      return 'error'
    }
    return percent > 85 ? 'warning' : 'primary'
  }

  const toActuals = (data: unknown) => ((data ?? []) as Actual[]).map(a => ({ ...a, actual_cents: Number(a.actual_cents) }))

  async function load () {
    loading.value = true
    const org = session.org!.id
    const [l, a, p, c, g, y] = await Promise.all([
      supabase.from('ledger_budgets').select('*').eq('organization_id', org).eq('year', year.value),
      supabase.rpc('ledger_budget_actuals', { org, y: year.value }),
      supabase.rpc('ledger_budget_actuals', { org, y: year.value - 1 }),
      supabase.from('ledger_categories').select('id, name').eq('organization_id', org).order('name'),
      supabase.from('groups').select('id, name').eq('organization_id', org).order('name'),
      supabase.from('ledger_years').select('*').eq('organization_id', org).eq('year', year.value).maybeSingle(),
    ])
    lines.value = ((l.data ?? []) as BudgetLine[]).map(x => ({ ...x, planned_cents: Number(x.planned_cents) }))
    actuals.value = toActuals(a.data)
    previous.value = toActuals(p.data)
    categories.value = (c.data ?? []) as Array<{ id: string, name: string }>
    groups.value = (g.data ?? []) as Array<{ id: string, name: string }>
    const closing = y.data as LedgerYear | null
    closed.value = !!closing && !closing.reopened_at
    loading.value = false
  }
  onMounted(load)
  watch(year, load)

  function edit (l: BudgetLine | null) {
    Object.assign(draft, l
      ? { id: l.id, direction: l.direction, category_id: l.category_id, group_id: l.group_id, planned: centsToInput(l.planned_cents), note: l.note }
      : { id: '', direction: 'out', category_id: '', group_id: null, planned: '', note: '' })
    open.value = true
  }

  async function save () {
    const row = {
      organization_id: session.org!.id, year: year.value, direction: draft.direction, category_id: draft.category_id,
      group_id: draft.group_id, planned_cents: parseCents(draft.planned)!, note: draft.note.trim(),
    }
    const { error } = draft.id
      ? await supabase.from('ledger_budgets').update(row).eq('id', draft.id)
      : await supabase.from('ledger_budgets').insert(row)
    if (error) {
      notify.error(error.code === '23505' ? 'Für diese Kategorie und Gruppe gibt es schon eine Planposition' : describeError(error))
      return false
    }
    notify.success('Gespeichert')
    await load()
    return true
  }

  async function remove () {
    if (!await confirm({ title: 'Planposition löschen?', text: 'Die Buchungen bleiben unverändert.', action: 'Löschen' })) {
      return
    }
    const { error } = await supabase.from('ledger_budgets').delete().eq('id', draft.id)
    if (error) {
      notify.error(describeError(error))
      return
    }
    open.value = false
    await load()
  }

  async function copyPrevious () {
    const { data, error } = await supabase.rpc('copy_ledger_budget', { org: session.org!.id, from_year: year.value - 1, to_year: year.value })
    if (error) {
      notify.error(describeError(error))
      return
    }
    notify.success(data ? `${data} Planpositionen übernommen` : 'Nichts zu übernehmen')
    await load()
  }
</script>

<style scoped>
.year-select {
  max-width: 140px;
}

.totals {
  display: flex;
  flex-wrap: wrap;
  gap: 8px 32px;
}

.totals div {
  display: flex;
  flex-direction: column;
}

.progress {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 140px;
}

.progress > :first-child {
  flex: 1;
}
</style>
