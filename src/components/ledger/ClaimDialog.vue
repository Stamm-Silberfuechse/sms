<template>
  <FormDialog
    v-model="open"
    :max-width="640"
    :on-submit="submit"
    submit-text="Einreichen"
    title="Auslage einreichen"
  >
    <p class="text-body-medium mb-4">Hast du etwas für den Stamm bezahlt? Reiche den Beleg ein (auch als Foto vom Handy) und gib an, wohin das Geld überwiesen werden soll.</p>

    <div class="form-grid">
      <v-text-field
        v-model="draft.title"
        class="full"
        data-test="claim-title"
        label="Wofür?"
        :rules="[(v: string) => !!v?.trim() || 'Bitte ausfüllen']"
      />

      <v-text-field
        v-model="draft.amount"
        data-test="claim-amount"
        inputmode="decimal"
        label="Betrag (€)"
        :rules="[(v: string) => (parseCents(v) ?? 0) > 0 || 'Bitte einen Betrag über 0 eingeben']"
      />

      <v-date-input v-model="draft.date" label="Datum der Ausgabe" :rules="[(v: Date | null) => !!v || 'Bitte ein Datum']" />

      <v-select
        v-model="draft.category_id"
        clearable
        item-title="name"
        item-value="id"
        :items="options.categories"
        label="Kategorie (optional)"
      />

      <v-select
        v-model="draft.action_id"
        clearable
        item-title="name"
        item-value="id"
        :items="options.actions"
        label="Aktion / Fahrt (optional)"
      />

      <v-text-field
        v-model="draft.holder"
        data-test="claim-holder"
        label="Kontoinhaber*in"
        :rules="[(v: string) => !!v?.trim() || 'Bitte ausfüllen']"
      />

      <v-text-field
        v-model="draft.iban"
        data-test="claim-iban"
        label="IBAN"
        :rules="[(v: string) => ibanValid(v) || 'Keine gültige IBAN']"
      />

      <v-textarea
        v-model="draft.note"
        auto-grow
        class="full"
        label="Anmerkung (optional)"
        rows="1"
      />

      <div class="full">
        <div class="text-body-small text-medium-emphasis mb-1">Belege</div>

        <div class="d-flex flex-wrap ga-2 align-center">
          <v-btn
            data-test="claim-pick"
            prepend-icon="mdi-upload"
            variant="tonal"
            @click="picker?.click()"
          >Datei wählen</v-btn>

          <v-btn
            data-test="claim-photo"
            prepend-icon="mdi-camera-outline"
            variant="tonal"
            @click="camera?.click()"
          >Foto aufnehmen</v-btn>
        </div>

        <input
          ref="picker"
          accept="application/pdf,image/jpeg,image/png,image/webp"
          class="d-none"
          data-test="claim-input"
          multiple
          type="file"
          @change="pick"
        >

        <input
          ref="camera"
          accept="image/*"
          capture="environment"
          class="d-none"
          type="file"
          @change="pick"
        >

        <v-chip
          v-for="(f, i) in files"
          :key="i"
          class="mt-2 mr-2"
          closable
          size="small"
          @click:close="files.splice(i, 1)"
        >{{ f.name }}</v-chip>

        <div v-if="files.length === 0" class="text-body-small text-warning mt-1">Ohne Beleg lässt sich die Auslage nicht erstatten.</div>
      </div>
    </div>
  </FormDialog>
</template>

<script lang="ts" setup>
  // Hand in a claim: what for, amount, date, bank details and the receipts. The bank details are encrypted by sms-api; the receipts follow as files.
  import { reactive, ref } from 'vue'
  import FormDialog from '@/components/FormDialog.vue'
  import { useNotify } from '@/composables/notify'
  import { describeError, supabase } from '@/plugins/supabase'
  import { useSessionStore } from '@/stores/session'
  import { api, ApiError, apiUpload } from '@/utils/api'
  import { ibanValid } from '@/utils/fees'
  import { dateToIso } from '@/utils/format'
  import { parseCents } from '@/utils/money'

  const emit = defineEmits<{ saved: [] }>()
  const session = useSessionStore()
  const notify = useNotify()
  const open = ref(false)
  const picker = ref<HTMLInputElement>()
  const camera = ref<HTMLInputElement>()
  const files = ref<File[]>([])
  const options = reactive({ categories: [] as Array<{ id: string, name: string }>, actions: [] as Array<{ id: string, name: string }> })
  const empty = () => ({ title: '', amount: '', date: new Date() as Date | null, category_id: null as string | null, action_id: null as string | null, holder: '', iban: '', note: '' })
  const draft = reactive(empty())

  async function show () {
    Object.assign(draft, empty(), { holder: session.name ?? '' })
    files.value = []
    open.value = true
    const { data } = await supabase.rpc('claim_options', { org: session.org!.id })
    options.categories = data?.categories ?? []
    options.actions = data?.actions ?? []
  }
  defineExpose({ show })

  function pick (event: Event) {
    const input = event.target as HTMLInputElement
    files.value.push(...(input.files ?? []))
    input.value = ''
  }

  async function submit () {
    if (files.value.length === 0) {
      notify.error('Bitte füge mindestens einen Beleg hinzu')
      return false
    }
    let id: string
    try {
      ({ id } = await api<{ id: string }>('/ledger/claims', {
        method: 'POST',
        body: JSON.stringify({
          org: session.org!.id, title: draft.title.trim(), amount_cents: parseCents(draft.amount), expense_date: dateToIso(draft.date),
          category_id: draft.category_id, action_id: draft.action_id, note: draft.note, holder: draft.holder.trim(), iban: draft.iban,
        }),
      }))
    } catch (error) {
      notify.error(error instanceof ApiError ? error.message : 'Einreichen fehlgeschlagen.')
      return false
    }
    for (const file of files.value) {
      try {
        await apiUpload(`/ledger/claims/${id}/receipts?name=${encodeURIComponent(file.name.replace(/\.[^.]+$/, ''))}`, file)
      } catch (error) {
        notify.error(`${file.name}: ${error instanceof ApiError ? error.message : 'Hochladen fehlgeschlagen.'}`)
      }
    }
    const { error } = await supabase.rpc('announce_ledger_claim', { claim: id })
    if (error) {
      notify.error(describeError(error))
    }
    notify.success('Eingereicht')
    emit('saved')
    return true
  }
</script>
