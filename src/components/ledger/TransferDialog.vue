<template>
  <FormDialog
    v-model="open"
    :max-width="520"
    :on-submit="save"
    submit-text="Umbuchen"
    title="Umbuchung zwischen Konten"
  >
    <p class="text-body-medium mb-4">Z. B. Bargeld abheben oder einzahlen. Der Gesamtbestand ändert sich nicht; es entstehen zwei verknüpfte Buchungen.</p>

    <div class="form-grid">
      <v-select
        v-model="draft.from"
        data-test="transfer-from"
        item-title="name"
        item-value="id"
        :items="accounts"
        label="Von Konto"
        :rules="[(v: string) => !!v || 'Bitte ein Konto']"
      />

      <v-select
        v-model="draft.to"
        data-test="transfer-to"
        item-title="name"
        item-value="id"
        :items="accounts.filter(a => a.id !== draft.from)"
        label="Auf Konto"
        :rules="[(v: string) => !!v || 'Bitte ein Konto']"
      />

      <v-date-input v-model="draft.date" label="Datum" :rules="[(v: Date | null) => !!v || 'Bitte ein Datum']" />

      <v-text-field
        v-model="draft.amount"
        inputmode="decimal"
        label="Betrag (€)"
        :rules="[(v: string) => (parseCents(v) ?? 0) > 0 || 'Bitte einen Betrag über 0 eingeben']"
      />

      <v-text-field v-model="draft.text" class="full" label="Buchungstext" :rules="[(v: string) => !!v?.trim() || 'Bitte ausfüllen']" />
    </div>
  </FormDialog>
</template>

<script lang="ts" setup>
  import type { LedgerAccount } from '@/types/db'
  // A transfer between two accounts (ledger: book_ledger_transfer).
  import { reactive, ref } from 'vue'
  import FormDialog from '@/components/FormDialog.vue'
  import { useNotify } from '@/composables/notify'
  import { describeError, supabase } from '@/plugins/supabase'
  import { useSessionStore } from '@/stores/session'
  import { dateToIso } from '@/utils/format'
  import { parseCents } from '@/utils/money'

  defineProps<{ accounts: LedgerAccount[] }>()
  const emit = defineEmits<{ saved: [] }>()
  const session = useSessionStore()
  const notify = useNotify()
  const open = ref(false)
  const draft = reactive({ from: '', to: '', date: new Date() as Date | null, amount: '', text: '' })

  function show () {
    Object.assign(draft, { from: '', to: '', date: new Date(), amount: '', text: '' })
    open.value = true
  }
  defineExpose({ show })

  async function save () {
    const { error } = await supabase.rpc('book_ledger_transfer', {
      org: session.org!.id, from_account: draft.from, to_account: draft.to, on_date: dateToIso(draft.date), cents: parseCents(draft.amount), note: draft.text.trim(),
    })
    if (error) {
      notify.error(describeError(error))
      return false
    }
    notify.success('Umgebucht')
    emit('saved')
    return true
  }
</script>
