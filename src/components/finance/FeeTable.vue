<template>
  <div>
    <v-card class="mb-4" variant="flat">
      <div class="toolbar pa-4">
        <v-select
          v-model="year"
          hide-details
          :items="years.map(y => y.year)"
          label="Jahr"
          no-data-text="Noch kein Jahr angelegt"
        />

        <template v-if="current">
          <v-text-field
            v-model="yearForm.amount"
            :disabled="!canWrite"
            hide-details
            label="Jahresbeitrag (12 Monate)"
            suffix="€"
            type="number"
            @change="saveYear"
          />

          <v-text-field
            v-model="yearForm.reference"
            :disabled="!canWrite"
            hide-details
            label="Verwendungszweck (der Vorname wird angehängt)"
            @change="saveYear"
          />
        </template>

        <v-btn v-if="canWrite" prepend-icon="mdi-plus" variant="tonal" @click="newYear">Jahr anlegen</v-btn>
      </div>
    </v-card>

    <v-card v-if="current" variant="flat">
      <div class="d-flex flex-wrap align-center ga-3 pa-4">
        <SearchField
          v-model="search"
        />

        <v-select
          v-model="show"
          hide-details
          :items="SHOW"
          label="Zeigen"
          max-width="260"
        />

        <v-spacer />

        <template v-if="canWrite">
          <v-btn
            :disabled="withoutEntry.length === 0"
            :loading="busy === 'fill'"
            prepend-icon="mdi-calendar-check-outline"
            variant="text"
            @click="fill(withoutEntry)"
          >
            Alle ohne Eintrag übernehmen ({{ withoutEntry.length }})
          </v-btn>

          <v-btn
            color="primary"
            :disabled="openRows.length === 0"
            prepend-icon="mdi-bank-transfer-in"
            variant="flat"
            @click="sepaOpen = true"
          >
            Lastschrift erstellen
          </v-btn>
        </template>
      </div>

      <div v-if="selected.length > 0 && canWrite" class="d-flex flex-wrap align-center ga-2 px-4 pb-3">
        <span class="text-body-medium">{{ selected.length }} ausgewählt:</span>
        <v-btn size="small" variant="tonal" @click="setMonths(selectedRows, 12)">Ganzes Jahr</v-btn>
        <v-btn size="small" variant="tonal" @click="fill(selectedRows)">Monate aus Ein-/Austritt</v-btn>
        <v-btn size="small" variant="tonal" @click="removeEntries(selectedRows)">Eintrag entfernen</v-btn>
      </div>

      <v-data-table
        v-model="selected"
        density="comfortable"
        :headers="headers"
        item-value="id"
        :items="shown"
        :items-per-page="100"
        :items-per-page-options="[50, 100, 250, -1]"
        :loading="loading"
        loading-text="Lädt …"
        no-data-text="Keine Mitglieder"
        :row-props="({ item }: { item: Row }) => ({ class: item.entry?.collected_at ? 'collected' : undefined })"
        :search="search"
        :show-select="canWrite"
        :sort-by="[{ key: 'name', order: 'asc' }]"
      >
        <template #[`item.name`]="{ item }">
          <router-link class="text-primary" :to="{ name: 'member', params: { id: item.id } }">{{ item.name }}</router-link>
          <div class="text-body-small text-medium-emphasis">{{ item.groups }}</div>
        </template>

        <template #[`item.period`]="{ item }">
          <span class="text-body-small">{{ item.period }}</span>
        </template>

        <template #[`item.bank`]="{ item }">
          <v-chip
            v-if="!item.problem"
            color="success"
            prepend-icon="mdi-check"
            size="small"
            variant="tonal"
          >Mandat</v-chip>

          <v-chip
            v-else
            color="warning"
            prepend-icon="mdi-alert-outline"
            size="small"
            variant="tonal"
          >{{ item.problem }}</v-chip>
        </template>

        <template #[`item.months`]="{ item }">
          <div class="d-flex align-center ga-1">
            <v-text-field
              class="months"
              density="compact"
              :disabled="!canWrite || !!item.entry?.collected_at"
              hide-details
              max-width="80"
              :model-value="item.entry?.months ?? ''"
              :placeholder="String(item.suggested)"
              type="number"
              @change="(e: Event) => setMonths([item], (e.target as HTMLInputElement).value)"
            />

            <v-btn
              v-if="canWrite && !item.entry?.collected_at && item.entry?.months !== 12"
              size="x-small"
              title="Ganzes Jahr"
              variant="tonal"
              @click="setMonths([item], 12)"
            >12</v-btn>
          </div>
        </template>

        <template #[`item.amount`]="{ item }">
          <span v-if="item.entry">{{ euro(item.amount) }}</span>
          <span v-else class="text-medium-emphasis">–</span>

          <v-icon
            v-if="item.entry?.amount !== null && item.entry?.amount !== undefined"
            class="ml-1"
            icon="mdi-pencil-outline"
            size="14"
            title="Eigener Betrag"
          />
        </template>

        <template #[`item.state`]="{ item }">
          <v-chip v-if="item.entry?.collected_at" color="success" size="small" variant="tonal">eingezogen {{ formatDate(item.entry.collected_at) }}</v-chip>
          <v-chip v-else-if="item.entry" size="small" variant="outlined">offen</v-chip>
          <span v-else class="text-medium-emphasis text-body-small">kein Eintrag</span>
        </template>

        <template #[`item.actions`]="{ item }">
          <v-menu v-if="canWrite && item.entry && !item.entry.collected_at" :close-on-content-click="false">
            <template #activator="{ props }">
              <v-btn
                v-bind="props"
                aria-label="Mehr"
                icon="mdi-dots-vertical"
                size="small"
                variant="text"
              />
            </template>

            <v-card min-width="260">
              <v-card-text>
                <v-text-field
                  v-model="ownAmount"
                  autofocus
                  hint="Leer: Jahresbeitrag anteilig"
                  label="Eigener Betrag"
                  persistent-hint
                  suffix="€"
                  type="number"
                  @focus="ownAmount = item.entry.amount === null ? '' : String(item.entry.amount)"
                />

                <v-text-field v-model="ownNote" class="mt-3" label="Notiz" @focus="ownNote = item.entry.note" />
              </v-card-text>

              <v-card-actions>
                <v-btn variant="text" @click="removeEntries([item])">Eintrag entfernen</v-btn>
                <v-spacer />
                <v-btn color="primary" variant="flat" @click="saveOwn(item)">Speichern</v-btn>
              </v-card-actions>
            </v-card>
          </v-menu>
        </template>

        <template #[`body.append`]>
          <tr class="sum">
            <td class="text-right text-medium-emphasis" :colspan="canWrite ? 5 : 4">
              {{ openRows.length }} offen · {{ collectedRows.length }} eingezogen
            </td>

            <td class="font-weight-medium">{{ euro(openTotal) }}</td>
            <td class="text-medium-emphasis text-body-small" colspan="2">offen · {{ euro(collectedTotal) }} eingezogen</td>
          </tr>
        </template>
      </v-data-table>
    </v-card>

    <v-card v-else-if="!loading" class="pa-8 text-center text-medium-emphasis" variant="flat">
      Lege ein Jahr mit seinem Beitrag an. Danach trägst du hier ein, wer wie viele Monate zahlt.
    </v-card>

    <FormDialog v-model="yearOpen" :on-submit="createYear" submit-text="Anlegen" title="Beitragsjahr anlegen">
      <div class="form-grid">
        <v-text-field v-model.number="yearDraft.year" label="Jahr" :rules="[(v: number) => v >= 2000 && v <= 2100 || 'Ein Jahr']" type="number" />

        <v-text-field
          v-model="yearDraft.amount"
          label="Jahresbeitrag"
          :rules="[(v: string) => Number(v) >= 0 || 'Ein Betrag']"
          suffix="€"
          type="number"
        />

        <v-text-field v-model="yearDraft.reference" class="full" label="Verwendungszweck" />
      </div>
    </FormDialog>

    <SepaDialog
      v-model="sepaOpen"
      :entries="openRows"
      :fee-year="current"
      @done="load"
    />
  </div>
</template>

<script lang="ts" setup>
  import type { FeeEntry, FeeRow, FeeYear } from '@/utils/fees'
  import { computed, onMounted, reactive, ref, watch } from 'vue'
  import FormDialog from '@/components/FormDialog.vue'
  // The fees of a year: every member with how many months they pay (whole year with one click, or the months
  // they belonged, e.g. left in October: 9), the amount, bank details, collected or open; SEPA direct debit of
  // the open ones. fees.read reads, fees.write (Kassenwart) edits.
  import SearchField from '@/components/ui/SearchField.vue'
  import { confirm } from '@/composables/confirm'
  import { useNotify } from '@/composables/notify'
  import { describeError, supabase } from '@/plugins/supabase'
  import { useOrganizationStore } from '@/stores/organization'
  import { useSessionStore } from '@/stores/session'
  import { STATUS_LABELS } from '@/types/db'
  import { api } from '@/utils/api'
  import { entryAmount, euro, monthsInYear } from '@/utils/fees'
  import { formatDate } from '@/utils/format'
  import SepaDialog from './SepaDialog.vue'

  type Row = FeeRow
  interface Person {
    id: string
    first_name: string
    last_name: string
    status: keyof typeof STATUS_LABELS
    member_since: string | null
    member_until: string | null
    group_memberships: Array<{ group_id: string }>
  }

  const SHOW = [
    { value: 'all', title: 'Alle' }, { value: 'missing', title: 'Ohne Eintrag' }, { value: 'open', title: 'Offen' },
    { value: 'collected', title: 'Eingezogen' }, { value: 'bank', title: 'Bankdaten fehlen' },
  ]

  const session = useSessionStore()
  const organization = useOrganizationStore()
  const notify = useNotify()
  const canWrite = computed(() => session.can('fees.write'))
  const loading = ref(true)
  const busy = ref('')
  const years = ref<FeeYear[]>([])
  const year = ref<number | null>(null)
  const persons = ref<Person[]>([])
  const entries = ref<FeeEntry[]>([])
  const bankProblems = ref<Record<string, string>>({})
  const selected = ref<string[]>([])
  const search = ref('')
  const show = ref('all')
  const yearForm = reactive({ amount: '', reference: '' })
  const yearOpen = ref(false)
  const yearDraft = reactive({ year: new Date().getFullYear(), amount: '', reference: '' })
  const sepaOpen = ref(false)
  const ownAmount = ref('')
  const ownNote = ref('')

  const current = computed(() => years.value.find(y => y.year === year.value) ?? null)
  const headers = computed(() => [
    { title: 'Name', key: 'name', sortable: true },
    { title: 'Mitglied', key: 'period', sortable: false },
    { title: 'Bank', key: 'bank', sortable: true, value: (r: Row) => r.problem || 'ok' },
    { title: 'Monate', key: 'months', sortable: true, value: (r: Row) => r.entry?.months ?? -1 },
    { title: 'Betrag', key: 'amount', sortable: true },
    { title: 'Status', key: 'state', sortable: true, value: (r: Row) => r.entry?.collected_at ?? (r.entry ? 'offen' : '') },
    { title: '', key: 'actions', sortable: false, align: 'end' as const, width: 48 },
  ])

  const rows = computed<Row[]>(() => {
    const y = year.value ?? 0
    const byPerson = new Map(entries.value.map(e => [e.person_id, e]))
    return persons.value.flatMap(p => {
      const entry = byPerson.get(p.id) ?? null
      const suggested = monthsInYear(y, p.member_since, p.member_until)
      const belongs = p.status !== 'none' && suggested > 0 && !(p.status === 'former' && !p.member_until)
      if (!entry && !belongs) {
        return []
      }
      return [{
        id: p.id,
        name: `${p.last_name}, ${p.first_name}`,
        first_name: p.first_name,
        groups: p.group_memberships.map(m => organization.groupById.get(m.group_id)?.name).filter(Boolean).join(', '),
        period: [p.member_since ? `seit ${formatDate(p.member_since)}` : '', p.member_until ? `bis ${formatDate(p.member_until)}` : ''].filter(Boolean).join(' ')
          || STATUS_LABELS[p.status]?.label || '',
        problem: bankProblems.value[p.id] ?? 'keine IBAN',
        suggested,
        entry,
        amount: entry && current.value ? entryAmount(entry, current.value.amount) : 0,
      }]
    })
  })
  const shown = computed(() => rows.value.filter(r => {
    switch (show.value) {
      case 'missing': { return !r.entry }
      case 'open': { return !!r.entry && !r.entry.collected_at }
      case 'collected': { return !!r.entry?.collected_at }
      case 'bank': { return !!r.problem }
      default: { return true }
    }
  }))
  const selectedRows = computed(() => rows.value.filter(r => selected.value.includes(r.id)))
  const withoutEntry = computed(() => rows.value.filter(r => !r.entry && r.suggested > 0))
  const openRows = computed(() => rows.value.filter(r => r.entry && !r.entry.collected_at && r.amount > 0))
  const collectedRows = computed(() => rows.value.filter(r => r.entry?.collected_at))
  const openTotal = computed(() => openRows.value.reduce((s, r) => s + r.amount, 0))
  const collectedTotal = computed(() => collectedRows.value.reduce((s, r) => s + r.amount, 0))

  async function load () {
    loading.value = true
    const orgId = session.org!.id
    const [y, p] = await Promise.all([
      supabase.from('fee_years').select('*').eq('organization_id', orgId).order('year', { ascending: false }),
      supabase.from('persons').select('id, first_name, last_name, status, member_since, member_until, group_memberships(group_id)').eq('organization_id', orgId).limit(5000),
    ])
    // bank details are encrypted; the table only needs to know what is missing for a debit
    bankProblems.value = await api<{ problems: Record<string, string> }>(`/finance/bank-status?org=${orgId}`)
      .then(r => r.problems)
      .catch(() => ({}))
    if (y.error || p.error) {
      notify.error(describeError((y.error ?? p.error)!))
    }
    years.value = (y.data ?? []) as FeeYear[]
    persons.value = (p.data ?? []) as unknown as Person[]
    if (year.value === null || !years.value.some(x => x.year === year.value)) {
      year.value = years.value.find(x => x.year === new Date().getFullYear())?.year ?? years.value[0]?.year ?? null
    }
    await loadEntries()
    loading.value = false
  }

  async function loadEntries () {
    if (year.value === null) {
      entries.value = []
      return
    }
    const { data, error } = await supabase.from('fee_entries').select('*').eq('organization_id', session.org!.id).eq('year', year.value).limit(5000)
    if (error) {
      notify.error(describeError(error))
    }
    entries.value = (data ?? []) as FeeEntry[]
    selected.value = []
  }

  watch(year, loadEntries)
  watch(current, y => {
    yearForm.amount = y ? String(y.amount) : ''
    yearForm.reference = y?.reference ?? ''
  }, { immediate: true })

  async function saveYear () {
    const { error } = await supabase.from('fee_years').update({ amount: Number(yearForm.amount) || 0, reference: yearForm.reference.trim() }).eq('organization_id', session.org!.id).eq('year', year.value!)
    if (error) {
      notify.error(describeError(error))
      return
    }
    notify.success('Gespeichert')
    const y = years.value.find(x => x.year === year.value)!
    Object.assign(y, { amount: Number(yearForm.amount) || 0, reference: yearForm.reference.trim() })
  }

  function newYear () {
    const next = Math.max(new Date().getFullYear() - 1, ...years.value.map(y => y.year)) + 1
    Object.assign(yearDraft, { year: years.value.some(y => y.year === new Date().getFullYear()) ? next : new Date().getFullYear(), amount: String(years.value[0]?.amount ?? ''), reference: '' })
    yearOpen.value = true
  }

  async function createYear (): Promise<boolean> {
    const { error } = await supabase.from('fee_years').insert({
      organization_id: session.org!.id, year: Number(yearDraft.year), amount: Number(yearDraft.amount) || 0,
      reference: yearDraft.reference.trim() || `Mitgliedsbeitrag ${yearDraft.year}`,
    })
    if (error) {
      notify.error(error.code === '23505' ? 'Dieses Jahr gibt es schon.' : describeError(error))
      return false
    }
    await load()
    year.value = Number(yearDraft.year)
    return true
  }

  async function upsert (list: Array<{ person_id: string, months: number }>) {
    const { data, error } = await supabase.from('fee_entries')
      .upsert(list.map(x => ({ organization_id: session.org!.id, year: year.value, ...x })), { onConflict: 'person_id,year' })
      .select('*')
    if (error) {
      notify.error(describeError(error))
      return false
    }
    const changed = new Map((data as FeeEntry[]).map(e => [e.person_id, e]))
    entries.value = [...entries.value.filter(e => !changed.has(e.person_id)), ...changed.values()]
    return true
  }

  async function setMonths (list: Row[], value: number | string) {
    const open = list.filter(r => !r.entry?.collected_at)
    if (value === '' || value === null) {
      return removeEntries(open)
    }
    const months = Math.min(12, Math.max(0, Math.round(Number(value))))
    if (open.length > 0 && await upsert(open.map(r => ({ person_id: r.id, months })))) {
      notify.success(open.length === 1 ? `${months} Monate` : `${open.length} × ${months} Monate`)
    }
  }

  /** the months from joining/leaving */
  async function fill (list: Row[]) {
    busy.value = 'fill'
    const open = list.filter(r => !r.entry?.collected_at && r.suggested > 0)
    if (open.length > 0 && await upsert(open.map(r => ({ person_id: r.id, months: r.suggested })))) {
      notify.success(`${open.length} Einträge`)
    }
    busy.value = ''
  }

  async function removeEntries (list: Row[]) {
    const ids = list.filter(r => r.entry && !r.entry.collected_at).map(r => r.entry!.id)
    if (ids.length === 0 || (ids.length > 1 && !(await confirm({ title: `${ids.length} Einträge entfernen?`, action: 'Entfernen' })))) {
      return
    }
    const { error } = await supabase.from('fee_entries').delete().in('id', ids)
    if (error) {
      notify.error(describeError(error))
      return
    }
    entries.value = entries.value.filter(e => !ids.includes(e.id))
  }

  async function saveOwn (row: Row) {
    const amount = ownAmount.value === '' ? null : Number(ownAmount.value)
    const { data, error } = await supabase.from('fee_entries').update({ amount, note: ownNote.value.trim() }).eq('id', row.entry!.id).select('*').single()
    if (error) {
      notify.error(describeError(error))
      return
    }
    entries.value = entries.value.map(e => e.id === row.entry!.id ? data as FeeEntry : e)
    notify.success('Gespeichert')
  }

  onMounted(load)
</script>

<style scoped>
.toolbar {
  display: grid;
  grid-template-columns: 140px 200px minmax(0, 1fr) auto;
  gap: 12px;
  align-items: center;
}

@media (max-width: 959px) {
  .toolbar {
    grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
  }
}

.months :deep(input) {
  text-align: right;
}

:deep(tr.collected > td) {
  color: rgba(var(--v-theme-on-surface), var(--v-medium-emphasis-opacity));
}

.sum td {
  border-top: 2px solid rgba(var(--v-border-color), var(--v-border-opacity));
}
</style>
