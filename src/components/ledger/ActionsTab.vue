<template>
  <v-card variant="flat">
    <div class="pa-4 d-flex flex-wrap align-center ga-3">
      <FilterChips
        v-model="status"
        :items="[{ title: 'Offen', value: 'offen' }, { title: 'Abgeschlossen', value: 'abgeschlossen' }, { title: 'Alle', value: 'all' }]"
        mandatory
      />

      <v-spacer />

      <v-btn
        v-if="canWrite"
        color="primary"
        prepend-icon="mdi-plus"
        variant="flat"
        @click="edit(null)"
      >Aktion anlegen</v-btn>
    </div>

    <v-data-table
      density="comfortable"
      :headers="headers"
      hover
      :items="shown"
      :loading="loading"
      loading-text="Lädt …"
      no-data-text="Noch keine Aktion oder Fahrt angelegt"
      :sort-by="[{ key: 'starts_on', order: 'desc' }]"
      @click:row="(_: Event, { item }: { item: LedgerAction }) => detail?.show(item)"
    >
      <template #[`item.period`]="{ item }">{{ period(item) }}</template>
      <template #[`item.budget_cents`]="{ item }">{{ item.budget_cents === null ? '–' : formatCents(item.budget_cents) }}</template>
      <template #[`item.income`]="{ item }"><span class="text-success">{{ formatCents(sumOf(item.id).income) }}</span></template>
      <template #[`item.expense`]="{ item }"><span class="text-error">{{ formatCents(sumOf(item.id).expense) }}</span></template>
      <template #[`item.balance`]="{ item }">{{ formatCents(sumOf(item.id).income - sumOf(item.id).expense) }}</template>

      <template #[`item.deviation`]="{ item }">
        <span v-if="item.budget_cents === null" class="text-medium-emphasis">–</span>

        <v-chip
          v-else
          :color="costOf(item) > item.budget_cents ? 'error' : 'success'"
          size="small"
          variant="tonal"
        >{{ formatCents(item.budget_cents - costOf(item)) }}</v-chip>
      </template>

      <template #[`item.status`]="{ item }">
        <v-chip :color="item.status === 'offen' ? 'primary' : undefined" size="small" variant="tonal">{{ item.status === 'offen' ? 'Offen' : 'Abgeschlossen' }}</v-chip>
      </template>

      <template #[`item.actions`]="{ item }">
        <v-btn
          v-if="canWrite"
          aria-label="Aktion bearbeiten"
          icon="mdi-pencil-outline"
          size="small"
          variant="text"
          @click.stop="edit(item)"
        />
      </template>
    </v-data-table>

    <ActionDetailDialog ref="detail" :categories="categories" @saved="load" />

    <FormDialog v-model="open" :max-width="600" :on-submit="save" :title="draft.id ? 'Aktion bearbeiten' : 'Aktion oder Fahrt anlegen'">
      <div class="form-grid">
        <v-text-field v-model="draft.name" class="full" label="Name" :rules="[(v: string) => !!v?.trim() || 'Bitte ausfüllen']" />
        <v-date-input v-model="draft.starts" clearable label="Von" />
        <v-date-input v-model="draft.ends" clearable label="Bis" :rules="[endOk]" />

        <v-text-field
          v-model="draft.budget"
          hint="optional"
          inputmode="decimal"
          label="Budget (€)"
          persistent-hint
          :rules="[(v: string) => !v?.trim() || parseCents(v) !== null || 'Bitte einen Betrag wie 12,50 eingeben']"
        />

        <v-select v-model="draft.status" :items="[{ title: 'Offen', value: 'offen' }, { title: 'Abgeschlossen', value: 'abgeschlossen' }]" label="Status" />

        <v-autocomplete
          v-model="draft.event_id"
          class="full"
          clearable
          hint="optional: die Fahrt im Kalender (für die Zahl der Teilnehmenden)"
          item-title="title"
          item-value="id"
          :items="events"
          label="Termin"
          persistent-hint
        />

        <v-textarea
          v-model="draft.note"
          auto-grow
          class="full"
          label="Notiz"
          rows="1"
        />
      </div>
    </FormDialog>
  </v-card>
</template>

<script lang="ts" setup>
  import type { LedgerAction } from '@/types/db'
  // Actions and trips of the cash book (ledger_actions): period, optional budget, open or closed.
  import { computed, onMounted, reactive, ref } from 'vue'
  import FormDialog from '@/components/FormDialog.vue'
  import ActionDetailDialog from '@/components/ledger/ActionDetailDialog.vue'
  import FilterChips from '@/components/ui/FilterChips.vue'
  import { useNotify } from '@/composables/notify'
  import { describeError, supabase } from '@/plugins/supabase'
  import { useSessionStore } from '@/stores/session'
  import { dateToIso, formatDate, isoToDate } from '@/utils/format'
  import { centsToInput, formatCents, parseCents } from '@/utils/money'

  const session = useSessionStore()
  const notify = useNotify()
  const canWrite = computed(() => session.can('ledger.write'))
  const headers = [
    { title: 'Name', key: 'name' },
    { title: 'Zeitraum', key: 'period', sortable: false },
    { title: 'Budget', key: 'budget_cents', align: 'end' as const },
    { title: 'Einnahmen', key: 'income', sortable: false, align: 'end' as const },
    { title: 'Ausgaben', key: 'expense', sortable: false, align: 'end' as const },
    { title: 'Saldo', key: 'balance', sortable: false, align: 'end' as const },
    { title: 'Budget übrig', key: 'deviation', sortable: false, align: 'end' as const },
    { title: 'Status', key: 'status' },
    { title: '', key: 'actions', sortable: false, align: 'end' as const },
  ]
  const items = ref<LedgerAction[]>([])
  const categories = ref<Array<{ id: string, name: string }>>([])
  const sums = ref(new Map<string, { income: number, expense: number }>())
  const sumOf = (id: string) => sums.value.get(id) ?? { income: 0, expense: 0 }
  // booked expenses plus the mileage entered in the trip settlement (not booked yet)
  const costOf = (a: LedgerAction) => sumOf(a.id).expense + (a.km ?? 0) * a.km_rate_cents
  const detail = ref<InstanceType<typeof ActionDetailDialog>>()
  const events = ref<{ id: string, title: string }[]>([])
  const loading = ref(true)
  const status = ref('offen')
  const shown = computed(() => items.value.filter(a => status.value === 'all' || a.status === status.value))
  const open = ref(false)
  const empty = () => ({ id: '', name: '', starts: null as Date | null, ends: null as Date | null, budget: '', status: 'offen', event_id: null as string | null, note: '' })
  const draft = reactive(empty())
  const endOk = (v: Date | null) => !v || !draft.starts || v >= draft.starts || 'Das Ende liegt vor dem Beginn'

  function period (a: LedgerAction) {
    if (!a.starts_on) {
      return '–'
    }
    return a.ends_on && a.ends_on !== a.starts_on ? `${formatDate(a.starts_on)} – ${formatDate(a.ends_on)}` : formatDate(a.starts_on)
  }

  async function load () {
    const org = session.org!.id
    const [a, e, c, m] = await Promise.all([
      supabase.from('ledger_actions').select('*').eq('organization_id', org).order('starts_on', { ascending: false, nullsFirst: true }),
      supabase.from('events').select('id, title').eq('organization_id', org).order('starts_at', { ascending: false }).limit(300),
      supabase.from('ledger_categories').select('id, name').eq('organization_id', org),
      supabase.rpc('ledger_action_summary', { org }),
    ])
    items.value = (a.data ?? []) as LedgerAction[]
    categories.value = (c.data ?? []) as Array<{ id: string, name: string }>
    sums.value = new Map(((m.data ?? []) as Array<{ action_id: string, income_cents: number, expense_cents: number }>).map(r => [r.action_id, { income: Number(r.income_cents), expense: Number(r.expense_cents) }]))
    events.value = (e.data ?? []) as { id: string, title: string }[]
    loading.value = false
  }
  onMounted(load)

  function edit (a: LedgerAction | null) {
    Object.assign(draft, a
      ? { id: a.id, name: a.name, starts: isoToDate(a.starts_on), ends: isoToDate(a.ends_on), budget: centsToInput(a.budget_cents), status: a.status, event_id: a.event_id, note: a.note }
      : empty())
    open.value = true
  }

  async function save () {
    const row = {
      organization_id: session.org!.id, name: draft.name.trim(), starts_on: dateToIso(draft.starts) || null, ends_on: dateToIso(draft.ends) || null,
      budget_cents: draft.budget.trim() ? parseCents(draft.budget) : null, status: draft.status, event_id: draft.event_id, note: draft.note.trim(),
    }
    const { error } = draft.id
      ? await supabase.from('ledger_actions').update(row).eq('id', draft.id)
      : await supabase.from('ledger_actions').insert(row)
    if (error) {
      notify.error(error.code === '23505' ? 'Eine Aktion mit diesem Namen gibt es schon' : describeError(error))
      return false
    }
    notify.success('Gespeichert')
    await load()
    return true
  }
</script>
