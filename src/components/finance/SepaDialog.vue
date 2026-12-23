<template>
  <FormDialog
    v-model="open"
    :max-width="720"
    :on-submit="create"
    :readonly="!!result"
    submit-text="XML erstellen"
    title="Lastschrift erstellen"
    @open="reset"
  >
    <template v-if="!result">
      <p class="text-body-medium mb-4">
        {{ ready.length }} offene Beiträge mit Bankdaten, zusammen <strong>{{ euro(total) }}</strong>.
        <span v-if="missing.length > 0" class="text-warning">{{ missing.length }} ohne vollständige Bankdaten werden übersprungen.</span>
      </p>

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
          hint="Der Vorname wird angehängt, z. B. „Mitgliedsbeitrag 2026 - Lena“"
          label="Verwendungszweck"
          persistent-hint
          :rules="[(v: string) => !!v?.trim() || 'Bitte ausfüllen']"
        />

        <v-select v-model="draft.schema" class="full" :items="SCHEMAS" label="Format" />
      </div>

      <v-expansion-panels v-if="missing.length > 0" class="mt-4" flat>
        <v-expansion-panel :title="`Übersprungen: ${missing.length}`">
          <v-expansion-panel-text>
            <div v-for="r in missing" :key="r.id" class="text-body-medium">{{ r.name }} – {{ r.problem }}</div>
          </v-expansion-panel-text>
        </v-expansion-panel>
      </v-expansion-panels>
    </template>

    <template v-else>
      <v-alert class="mb-4" type="success" variant="tonal">
        {{ result.count }} Lastschriften über {{ euro(result.total) }} erstellt. Lade die Datei im Online-Banking unter
        „SEPA-Datei-Upload“ / „Sammler einreichen“ hoch.
      </v-alert>

      <v-btn color="primary" prepend-icon="mdi-download" variant="flat" @click="downloadXml(result.id)">XML herunterladen</v-btn>

      <div v-if="result.skipped.length > 0" class="mt-4">
        <div class="text-title-small mb-1">Übersprungen ({{ result.skipped.length }}) – diese Beiträge bitte von Hand einziehen:</div>
        <div v-for="s in result.skipped" :key="s.entry_id" class="text-body-medium">{{ s.name }} – {{ s.reason }}</div>
      </div>
    </template>
  </FormDialog>
</template>

<script lang="ts" setup>
  // Builds the SEPA direct debit file (pain.008) of the open fees on the server (sms-api, python-sepaxml) and offers
  // it for download; the included fees are marked as collected.
  import type { FeeRow, FeeYear } from '@/utils/fees'
  import { format } from 'date-fns'
  import { computed, reactive, ref } from 'vue'
  import CreditorAccountField from '@/components/finance/CreditorAccountField.vue'
  import FormDialog from '@/components/FormDialog.vue'
  import { useNotify } from '@/composables/notify'
  import { useSessionStore } from '@/stores/session'
  import { api, ApiError } from '@/utils/api'
  import { euro, suggestedCollectionDate } from '@/utils/fees'
  import { downloadSepa } from '@/utils/finance'

  const SEQ = [
    { value: 'RCUR', title: 'Wiederkehrend (RCUR)' }, { value: 'FRST', title: 'Erste einer Folge (FRST)' },
    { value: 'OOFF', title: 'Einmalig (OOFF)' }, { value: 'FNAL', title: 'Letzte einer Folge (FNAL)' },
  ]
  const SCHEMAS = ['pain.008.001.08', 'pain.008.001.02', 'pain.008.001.09', 'pain.008.001.10']

  const props = defineProps<{ entries: FeeRow[], feeYear: FeeYear | null }>()
  const emit = defineEmits<{ done: [] }>()
  const open = defineModel<boolean>({ default: false })
  const session = useSessionStore()
  const notify = useNotify()
  const draft = reactive({ date: null as Date | null, reference: '', seqType: 'RCUR', schema: 'pain.008.001.08' })
  const account = ref<string | null>(null)
  const result = ref<{ id: string, count: number, total: number, skipped: Array<{ entry_id: string, name: string, reason: string }> } | null>(null)

  const ready = computed(() => props.entries.filter(r => !r.problem))
  const missing = computed(() => props.entries.filter(r => r.problem))
  const total = computed(() => ready.value.reduce((s, r) => s + r.amount, 0))

  function reset () {
    result.value = null
    Object.assign(draft, { date: suggestedCollectionDate(), reference: props.feeYear?.reference || `Mitgliedsbeitrag ${props.feeYear?.year}`, seqType: 'RCUR', schema: 'pain.008.001.08' })
  }

  const downloadXml = (id: string) => downloadSepa(session.org!.id, id)

  async function create (): Promise<boolean> {
    try {
      result.value = await api('/finance/sepa', {
        method: 'POST',
        body: JSON.stringify({
          org: session.org!.id, account: account.value, year: props.feeYear!.year, collection_date: format(draft.date!, 'yyyy-MM-dd'),
          reference: draft.reference.trim(), seq_type: draft.seqType, schema: draft.schema,
          entry_ids: ready.value.map(r => r.entry!.id),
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
