<template>
  <v-card variant="flat">
    <v-card-item subtitle="Sie stehen auf jeder Lastschrift-Datei (SEPA)" title="Gläubigerdaten für Lastschriften" />

    <v-form ref="form" class="px-4 px-sm-6 pb-4 pb-sm-6" :readonly="!session.can('fees.write')" @submit.prevent="save">
      <div class="form-grid creditor">
        <v-text-field
          v-model="draft.creditor_name"
          class="full"
          hint="Wie bei der Bank hinterlegt"
          label="Zahlungsempfänger"
          persistent-hint
          :rules="[required]"
        />

        <v-text-field
          v-model="draft.creditor_iban"
          hint="Konto, auf das eingezogen wird"
          label="IBAN"
          persistent-hint
          :rules="[required, (v: string) => ibanValid(v) || 'Keine gültige IBAN']"
        />

        <v-text-field
          v-model="draft.creditor_bic"
          hint="Steht auf dem Kontoauszug"
          label="BIC"
          persistent-hint
          :rules="[required, (v: string) => /^[A-Z]{4}[A-Z]{2}[A-Z0-9]{2}([A-Z0-9]{3})?$/.test(v.replace(/\s+/g, '').toUpperCase()) || 'Keine gültige BIC']"
        />

        <v-text-field
          v-model="draft.creditor_id"
          hint="z. B. DE98ZZZ09999999999"
          label="Gläubiger-Identifikationsnummer"
          persistent-hint
          :rules="[required, (v: string) => /^[A-Z]{2}\d{2}[A-Z0-9]{3}[A-Z0-9+]{1,28}$/i.test(v.replace(/\s+/g, '')) || 'Ungültig']"
        />
      </div>

      <p class="text-body-small text-medium-emphasis mt-6">
        Die Bankdaten der Mitglieder (Kontoinhaber*in, IBAN, BIC, Mandatsreferenz, Mandatsdatum) stehen auf deren Seite im Bereich „Bankverbindung“.
      </p>

      <div v-if="session.can('fees.write')" class="mt-4">
        <v-btn color="primary" :loading="busy" type="submit" variant="flat">Speichern</v-btn>
      </div>
    </v-form>
  </v-card>
</template>

<script lang="ts" setup>
  // The creditor of the organization's direct debits (fee_settings).
  import { onMounted, reactive, ref } from 'vue'
  import { useNotify } from '@/composables/notify'
  import { describeError, supabase } from '@/plugins/supabase'
  import { useSessionStore } from '@/stores/session'
  import { ibanValid } from '@/utils/fees'

  const session = useSessionStore()
  const notify = useNotify()
  const form = ref<{ validate: () => Promise<{ valid: boolean }> }>()
  const busy = ref(false)
  const draft = reactive({ creditor_name: '', creditor_iban: '', creditor_bic: '', creditor_id: '' })
  const required = (v: string) => !!v?.trim() || 'Bitte ausfüllen'

  onMounted(async () => {
    const { data } = await supabase.from('fee_settings').select('*').eq('organization_id', session.org!.id).maybeSingle()
    if (data) {
      Object.assign(draft, { creditor_name: data.creditor_name, creditor_iban: data.creditor_iban, creditor_bic: data.creditor_bic, creditor_id: data.creditor_id })
    } else {
      draft.creditor_name = session.org?.name ?? ''
    }
  })

  async function save () {
    if (!(await form.value!.validate()).valid) {
      return
    }
    busy.value = true
    const clean = (v: string) => v.replace(/\s+/g, '').toUpperCase()
    const { error } = await supabase.from('fee_settings').upsert({
      organization_id: session.org!.id, creditor_name: draft.creditor_name.trim(), creditor_iban: clean(draft.creditor_iban),
      creditor_bic: clean(draft.creditor_bic), creditor_id: clean(draft.creditor_id),
    })
    busy.value = false
    if (error) {
      notify.error(describeError(error))
      return
    }
    notify.success('Gespeichert')
  }
</script>

<style scoped>
.creditor {
  max-width: 720px;
}
</style>
