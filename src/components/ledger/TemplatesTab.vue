<template>
  <v-card variant="flat">
    <div class="pa-4 d-flex flex-wrap align-center ga-3">
      <p class="text-body-medium text-medium-emphasis mb-0">
        Wiederkehrende Buchungen wie Versicherung oder Miete. Eine Vorlage bucht nichts selbst: Wenn sie fällig ist, erzeugt sie einen Entwurf, den du prüfst und buchst.
      </p>

      <v-spacer />

      <template v-if="canWrite">
        <v-btn
          color="primary"
          data-test="generate-drafts"
          :disabled="dueCount === 0"
          :loading="generating"
          prepend-icon="mdi-calendar-check-outline"
          variant="tonal"
          @click="generate"
        >Fällige Entwürfe erzeugen{{ dueCount ? ` (${dueCount})` : '' }}</v-btn>

        <v-btn
          color="primary"
          data-test="new-template"
          prepend-icon="mdi-plus"
          variant="flat"
          @click="edit(null)"
        >Vorlage</v-btn>
      </template>
    </div>

    <v-data-table
      density="comfortable"
      :headers="headers"
      :items="items"
      :loading="loading"
      loading-text="Lädt …"
      no-data-text="Noch keine Vorlage"
    >
      <template #[`item.name`]="{ item }">
        {{ item.name }}
        <v-chip v-if="!item.active" class="ml-2" size="x-small" variant="tonal">pausiert</v-chip>
      </template>

      <template #[`item.account`]="{ item }">{{ accountName(item.account_id) }}</template>

      <template #[`item.amount`]="{ item }">
        <span :class="item.direction === 'out' ? 'text-error' : 'text-success'">{{ formatCents(item.direction === 'out' ? -item.amount_cents : item.amount_cents) }}</span>
      </template>

      <template #[`item.period`]="{ item }">{{ periodLabel(item.period) }}</template>

      <template #[`item.next_due`]="{ item }">
        <v-chip :color="isDue(item, today) ? 'warning' : undefined" size="small" variant="tonal">{{ formatDate(item.next_due) }}</v-chip>
      </template>

      <template #[`item.actions`]="{ item }">
        <v-btn
          v-if="canWrite"
          aria-label="Vorlage bearbeiten"
          icon="mdi-pencil-outline"
          size="small"
          variant="text"
          @click="edit(item)"
        />
      </template>
    </v-data-table>

    <FormDialog v-model="open" :max-width="640" :on-submit="save" :title="draft.id ? 'Vorlage bearbeiten' : 'Vorlage anlegen'">
      <div class="form-grid">
        <v-text-field
          v-model="draft.name"
          class="full"
          data-test="template-name"
          label="Name der Vorlage"
          :rules="[(v: string) => !!v?.trim() || 'Bitte ausfüllen']"
        />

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

        <v-select
          v-model="draft.account_id"
          data-test="template-account"
          item-title="name"
          item-value="id"
          :items="accounts"
          label="Konto"
          :rules="[(v: string) => !!v || 'Bitte ein Konto wählen']"
        />

        <v-text-field
          v-model="draft.amount"
          data-test="template-amount"
          inputmode="decimal"
          label="Betrag (€)"
          :rules="[(v: string) => (parseCents(v) ?? 0) > 0 || 'Bitte einen Betrag über 0 eingeben']"
        />

        <v-text-field
          v-model="draft.text"
          class="full"
          data-test="template-text"
          label="Buchungstext"
          :rules="[(v: string) => !!v?.trim() || 'Bitte ausfüllen']"
        />

        <v-select
          v-model="draft.category_id"
          data-test="template-category"
          item-title="name"
          item-value="id"
          :items="categories"
          label="Kategorie"
          :rules="[(v: string) => !!v || 'Bitte eine Kategorie wählen']"
        />

        <v-select
          v-model="draft.action_id"
          clearable
          item-title="name"
          item-value="id"
          :items="actions"
          label="Aktion / Fahrt (optional)"
        />

        <v-select
          v-model="draft.group_id"
          clearable
          item-title="name"
          item-value="id"
          :items="groups"
          label="Stufe / Gruppe (optional)"
        />

        <v-select v-model="draft.period" :items="[...PERIODS]" label="Turnus" />

        <v-date-input
          v-model="draft.next_due"
          data-test="template-due"
          :hint="draft.id ? 'Nächste Fälligkeit' : 'Erste Fälligkeit'"
          label="Fällig am"
          persistent-hint
          :rules="[(v: Date | null) => !!v || 'Bitte ein Datum']"
        />

        <v-switch v-model="draft.active" hide-details label="Aktiv (pausiert: keine Entwürfe)" />
      </div>
    </FormDialog>
  </v-card>
</template>

<script lang="ts" setup>
  import type { LedgerAccount, LedgerAction, LedgerCategory, LedgerTemplate } from '@/types/db'
  // Templates of recurring bookings (ledger_templates): they create drafts when they are due; the treasurer checks and books them.
  import { computed, onMounted, reactive, ref } from 'vue'
  import { useRouter } from 'vue-router'
  import FormDialog from '@/components/FormDialog.vue'
  import { useNotify } from '@/composables/notify'
  import { describeError, supabase } from '@/plugins/supabase'
  import { useSessionStore } from '@/stores/session'
  import { dateToIso, formatDate, isoToDate } from '@/utils/format'
  import { isDue, periodLabel, PERIODS } from '@/utils/ledger'
  import { centsToInput, formatCents, parseCents } from '@/utils/money'

  const session = useSessionStore()
  const notify = useNotify()
  const router = useRouter()
  const canWrite = computed(() => session.can('ledger.write'))
  const headers = [
    { title: 'Vorlage', key: 'name' },
    { title: 'Konto', key: 'account', sortable: false },
    { title: 'Betrag', key: 'amount', sortable: false, align: 'end' as const },
    { title: 'Turnus', key: 'period' },
    { title: 'Nächste Fälligkeit', key: 'next_due' },
    { title: '', key: 'actions', sortable: false, align: 'end' as const },
  ]
  const items = ref<LedgerTemplate[]>([])
  const accounts = ref<LedgerAccount[]>([])
  const categories = ref<LedgerCategory[]>([])
  const actions = ref<LedgerAction[]>([])
  const groups = ref<Array<{ id: string, name: string }>>([])
  const loading = ref(true)
  const generating = ref(false)
  const open = ref(false)
  const today = dateToIso(new Date())
  const dueCount = computed(() => items.value.filter(t => isDue(t, today)).length)
  function empty () {
    return {
      id: '', name: '', direction: 'out' as 'in' | 'out', account_id: '', amount: '', text: '', category_id: '', action_id: null as string | null,
      group_id: null as string | null, period: 'monthly' as LedgerTemplate['period'], next_due: new Date() as Date | null, active: true,
    }
  }
  const draft = reactive(empty())
  const accountName = (id: string) => accounts.value.find(a => a.id === id)?.name ?? '–'

  async function load () {
    const org = session.org!.id
    const [t, a, c, ac, g] = await Promise.all([
      supabase.from('ledger_templates').select('*').eq('organization_id', org).order('next_due'),
      supabase.from('ledger_accounts').select('*').eq('organization_id', org).eq('active', true).order('name'),
      supabase.from('ledger_categories').select('*').eq('organization_id', org).eq('active', true).order('name'),
      supabase.from('ledger_actions').select('*').eq('organization_id', org).eq('status', 'offen').order('name'),
      supabase.from('groups').select('id, name').eq('organization_id', org).order('name'),
    ])
    items.value = ((t.data ?? []) as LedgerTemplate[]).map(x => ({ ...x, amount_cents: Number(x.amount_cents) }))
    accounts.value = (a.data ?? []) as LedgerAccount[]
    categories.value = (c.data ?? []) as LedgerCategory[]
    actions.value = (ac.data ?? []) as LedgerAction[]
    groups.value = (g.data ?? []) as Array<{ id: string, name: string }>
    loading.value = false
  }
  onMounted(load)

  function edit (t: LedgerTemplate | null) {
    Object.assign(draft, t
      ? {
        id: t.id, name: t.name, direction: t.direction, account_id: t.account_id, amount: centsToInput(t.amount_cents), text: t.text, category_id: t.category_id,
        action_id: t.action_id, group_id: t.group_id, period: t.period, next_due: isoToDate(t.next_due), active: t.active,
      }
      : empty())
    open.value = true
  }

  async function save () {
    const due = draft.next_due!
    const row = {
      organization_id: session.org!.id, name: draft.name.trim(), direction: draft.direction, account_id: draft.account_id, amount_cents: parseCents(draft.amount)!,
      text: draft.text.trim(), category_id: draft.category_id, action_id: draft.action_id, group_id: draft.group_id, period: draft.period,
      anchor_day: due.getDate(), next_due: dateToIso(due), active: draft.active,
    }
    const { error } = draft.id
      ? await supabase.from('ledger_templates').update(row).eq('id', draft.id)
      : await supabase.from('ledger_templates').insert(row)
    if (error) {
      notify.error(describeError(error))
      return false
    }
    notify.success('Gespeichert')
    await load()
    return true
  }

  async function generate () {
    generating.value = true
    const { data, error } = await supabase.rpc('generate_ledger_drafts', { org: session.org!.id })
    generating.value = false
    if (error) {
      notify.error(describeError(error))
      return
    }
    notify.success(`${data} Entwürfe erzeugt`)
    await load()
    if (data) {
      router.push({ query: { tab: 'entries', status: 'draft' } })
    }
  }
</script>
