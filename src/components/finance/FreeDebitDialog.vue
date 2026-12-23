<template>
  <FormDialog
    v-model="open"
    :max-width="720"
    :on-submit="create"
    :readonly="!!result"
    submit-text="Erstellen"
    title="Neue Lastschrift"
    @open="reset"
  >
    <template #activator="{ props: activator }">
      <v-btn
        v-bind="activator"
        color="primary"
        prepend-icon="mdi-plus"
        variant="flat"
      >Neue Lastschrift</v-btn>
    </template>

    <v-progress-linear v-if="loading" indeterminate />

    <template v-else-if="!result">
      <p class="text-body-medium mb-4">Zieht einen Betrag von frei gewählten Mitgliedern ein, unabhängig von Beiträgen und Terminen.</p>

      <div class="form-grid">
        <CreditorAccountField v-model="account" />

        <v-date-input
          v-model="draft.date"
          hint="Ein Bankarbeitstag, ein paar Tage im Voraus"
          label="Einzugsdatum"
          persistent-hint
          :rules="[(v: Date | null) => !!v || 'Bitte ein Datum']"
        />

        <v-select v-model="draft.seqType" :items="SEQ" label="Lastschriftart" />

        <v-text-field
          v-model="draft.reference"
          class="full"
          label="Verwendungszweck"
          :rules="[(v: string) => !!v?.trim() || 'Bitte ausfüllen']"
        />

        <v-autocomplete
          v-model="chosen"
          chips
          class="full"
          closable-chips
          item-title="name"
          item-value="id"
          :items="people"
          label="Mitglieder"
          multiple
        />

        <v-text-field
          v-model="draft.amount"
          hint="gilt für alle gewählten, unten einzeln änderbar"
          inputmode="decimal"
          label="Betrag je Person (€)"
          persistent-hint
          @update:model-value="applyAmount"
        />
      </div>

      <v-table v-if="chosen.length > 0" class="mt-4" density="compact">
        <tbody>
          <tr v-for="id in chosen" :key="id">
            <td>{{ nameOf(id) }}</td>

            <td class="text-medium-emphasis">
              <span v-if="problems[id]" class="text-warning">{{ problems[id] }}</span>
            </td>

            <td style="width: 140px;">
              <v-text-field
                v-model="amounts[id]"
                density="compact"
                hide-details
                inputmode="decimal"
                suffix="€"
                variant="outlined"
              />
            </td>
          </tr>
        </tbody>
      </v-table>

      <p v-if="chosen.length > 0" class="mt-3 text-body-medium">
        Zusammen <strong>{{ euro(total) }}</strong>
        <span v-if="blocked > 0" class="text-warning"> · {{ blocked }} ohne vollständige Bankdaten werden übersprungen.</span>
      </p>
    </template>

    <template v-else>
      <v-alert class="mb-4" type="success" variant="tonal">
        {{ result.count }} Lastschriften über {{ euro(result.total) }} erstellt. Lade die Datei im Online-Banking unter
        „SEPA-Datei-Upload“ hoch.
      </v-alert>

      <v-btn color="primary" prepend-icon="mdi-download" variant="flat" @click="downloadSepa(session.org!.id, result.id)">XML herunterladen</v-btn>

      <div v-if="result.skipped.length > 0" class="mt-4">
        <div class="text-title-small mb-1">Ausgelassen ({{ result.skipped.length }}):</div>
        <div v-for="(s, n) in result.skipped" :key="n" class="text-body-medium">{{ s.name }} – {{ s.reason }}</div>
      </div>
    </template>
  </FormDialog>
</template>

<script lang="ts" setup>
  // A direct debit that belongs to no fee year and no event (Kassenwart): pick members and amounts, the SEPA file is built on the
  // server (sms-api) and offered for download. It shows up under Lastschriften and can be taken back there.
  import { format } from 'date-fns'
  import { computed, reactive, ref } from 'vue'
  import CreditorAccountField from '@/components/finance/CreditorAccountField.vue'
  import FormDialog from '@/components/FormDialog.vue'
  import { useNotify } from '@/composables/notify'
  import { describeError, supabase } from '@/plugins/supabase'
  import { useSessionStore } from '@/stores/session'
  import { api, ApiError } from '@/utils/api'
  import { euro, suggestedCollectionDate } from '@/utils/fees'
  import { downloadSepa } from '@/utils/finance'

  const SEQ = [{ value: 'OOFF', title: 'Einmalig (OOFF)' }, { value: 'RCUR', title: 'Wiederkehrend (RCUR)' }, { value: 'FRST', title: 'Erste einer Folge (FRST)' }]

  const emit = defineEmits<{ done: [] }>()
  const open = ref(false)
  const session = useSessionStore()
  const notify = useNotify()
  const loading = ref(false)
  const people = ref<Array<{ id: string, name: string }>>([])
  const problems = ref<Record<string, string>>({})
  const chosen = ref<string[]>([])
  const amounts = reactive<Record<string, string>>({})
  const draft = reactive({ date: null as Date | null, reference: '', seqType: 'OOFF', amount: '' })
  const account = ref<string | null>(null)
  const result = ref<{ id: string, count: number, total: number, skipped: Array<{ name: string, reason: string }> } | null>(null)

  const parse = (v: string | undefined) => Number((v ?? '').replace(',', '.')) || 0
  const total = computed(() => chosen.value.filter(id => !problems.value[id]).reduce((sum, id) => sum + parse(amounts[id]), 0))
  const blocked = computed(() => chosen.value.filter(id => problems.value[id]).length)
  const nameOf = (id: string) => people.value.find(p => p.id === id)?.name ?? ''

  function applyAmount () {
    for (const id of chosen.value) {
      amounts[id] = draft.amount
    }
  }

  async function reset () {
    result.value = null
    chosen.value = []
    for (const key of Object.keys(amounts)) {
      delete amounts[key]
    }
    Object.assign(draft, { date: suggestedCollectionDate(new Date(), 2), reference: '', seqType: 'OOFF', amount: '' })
    loading.value = true
    try {
      const { data, error } = await supabase.from('persons').select('id, first_name, last_name').eq('organization_id', session.org!.id).order('last_name').order('first_name')
      if (error) {
        throw new Error(describeError(error))
      }
      people.value = (data ?? []).map(p => ({ id: p.id as string, name: `${p.first_name} ${p.last_name}` }))
      problems.value = (await api<{ problems: Record<string, string> }>(`/finance/bank-status?org=${session.org!.id}`)).problems
    } catch (error) {
      notify.error(error instanceof Error ? error.message : 'Das hat nicht geklappt.')
      open.value = false
    } finally {
      loading.value = false
    }
  }

  async function create (): Promise<boolean> {
    const items = chosen.value.map(id => ({ person_id: id, amount: parse(amounts[id]) }))
    if (items.every(i => i.amount <= 0)) {
      notify.error('Bitte Mitglieder und Beträge eintragen.')
      return false
    }
    try {
      result.value = await api('/finance/free-debit', {
        method: 'POST',
        body: JSON.stringify({
          org: session.org!.id, account: account.value, collection_date: format(draft.date!, 'yyyy-MM-dd'), reference: draft.reference.trim(), seq_type: draft.seqType, items,
        }),
      })
      emit('done')
    } catch (error) {
      notify.error(error instanceof ApiError ? error.message : 'Das hat nicht geklappt.')
    }
    // the dialog stays open with the result
    return false
  }
</script>
