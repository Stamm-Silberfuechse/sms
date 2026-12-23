<template>
  <FormDialog
    v-model="open"
    :max-width="720"
    :on-submit="create"
    :readonly="!!result"
    submit-text="Erstellen"
    :title="`Lastschrifteinzug: ${event.title}`"
    @open="reset"
  >
    <template #activator="{ props: activator }">
      <v-btn
        v-bind="activator"
        prepend-icon="mdi-bank-transfer-in"
        variant="tonal"
      >Lastschrifteinzug erstellen</v-btn>
    </template>

    <v-progress-linear v-if="loading" indeterminate />

    <template v-else-if="!result && preview">
      <p class="text-body-medium mb-4">
        {{ preview.items.length }} Mitglieder werden mit je {{ euro(Number(event.registration_fee)) }} belastet, zusammen
        <strong>{{ euro(preview.total) }}</strong>.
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

        <v-text-field
          v-model="draft.reference"
          label="Verwendungszweck"
          :rules="[(v: string) => !!v?.trim() || 'Bitte ausfüllen']"
        />
      </div>

      <v-table class="mt-4" density="compact">
        <tbody>
          <tr v-for="i in preview.items" :key="i.person_id">
            <td>{{ i.name }}</td>
            <td class="text-end">{{ euro(i.amount) }}</td>
          </tr>
        </tbody>
      </v-table>

      <v-expansion-panels v-if="preview.skipped.length > 0" class="mt-4" flat>
        <v-expansion-panel :title="`Ausgelassen: ${preview.skipped.length}`">
          <v-expansion-panel-text>
            <div v-for="(s, n) in preview.skipped" :key="n" class="text-body-medium">{{ s.name }} – {{ s.reason }}</div>
          </v-expansion-panel-text>
        </v-expansion-panel>
      </v-expansion-panels>

      <v-alert v-if="preview.items.length === 0" class="mt-4" type="info" variant="tonal">Es gibt niemanden, der eingezogen werden kann.</v-alert>
    </template>

    <template v-else-if="result">
      <v-alert class="mb-4" type="success" variant="tonal">
        {{ result.count }} Lastschriften über {{ euro(result.total) }} erstellt, die Anmeldungen gelten als bezahlt. Lade die Datei im
        Online-Banking unter „SEPA-Datei-Upload“ hoch.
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
  // Direct debit of the participation fee of an event whose registration is closed: shows who is debited and who is left out, then
  // builds the SEPA file on the server (sms-api) and offers it for download. The debited registrations count as paid afterwards.
  import type { Event } from '@/types/db'
  import { format } from 'date-fns'
  import { reactive, ref } from 'vue'
  import CreditorAccountField from '@/components/finance/CreditorAccountField.vue'
  import FormDialog from '@/components/FormDialog.vue'
  import { useNotify } from '@/composables/notify'
  import { useSessionStore } from '@/stores/session'
  import { api, ApiError } from '@/utils/api'
  import { euro, suggestedCollectionDate } from '@/utils/fees'
  import { downloadSepa } from '@/utils/finance'

  interface Preview {
    title: string
    items: Array<{ person_id: string, name: string, amount: number }>
    skipped: Array<{ name: string, reason: string }>
    total: number
    closed: boolean
  }

  const props = defineProps<{ event: Pick<Event, 'id' | 'title' | 'starts_at' | 'registration_fee'> }>()
  const emit = defineEmits<{ done: [] }>()
  const open = ref(false)
  const session = useSessionStore()
  const notify = useNotify()
  const loading = ref(false)
  const preview = ref<Preview | null>(null)
  const result = ref<{ id: string, count: number, total: number, skipped: Array<{ name: string, reason: string }> } | null>(null)
  const draft = reactive({ date: null as Date | null, reference: '' })
  const account = ref<string | null>(null)

  async function reset () {
    result.value = null
    preview.value = null
    Object.assign(draft, { date: suggestedCollectionDate(new Date(), 2), reference: `${props.event.title} ${new Date(props.event.starts_at).getFullYear()}` })
    loading.value = true
    try {
      preview.value = await api<Preview>(`/finance/event-debit/preview?org=${session.org!.id}&event=${props.event.id}`)
    } catch (error) {
      notify.error(error instanceof ApiError ? error.message : 'Das hat nicht geklappt.')
      open.value = false
    } finally {
      loading.value = false
    }
  }

  async function create (): Promise<boolean> {
    try {
      result.value = await api('/finance/event-debit', {
        method: 'POST',
        body: JSON.stringify({ org: session.org!.id, account: account.value, event: props.event.id, collection_date: format(draft.date!, 'yyyy-MM-dd'), reference: draft.reference.trim() }),
      })
      emit('done')
    } catch (error) {
      notify.error(error instanceof ApiError ? error.message : 'Das hat nicht geklappt.')
    }
    // the dialog stays open with the result
    return false
  }
</script>
