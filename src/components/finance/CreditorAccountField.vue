<template>
  <v-alert
    v-if="loaded && creditors.length === 0"
    class="full"
    data-test="no-creditor"
    density="compact"
    type="warning"
    variant="tonal"
  >
    Noch kein Konto mit Gläubigerdaten: Trage sie unter Kassenbuch → Konten beim Bankkonto ein, auf das eingezogen wird.
  </v-alert>

  <v-select
    v-else
    v-model="account"
    class="full"
    data-test="creditor-account"
    :hint="hint"
    item-title="name"
    item-value="id"
    :items="creditors"
    label="Einziehen auf Konto"
    :loading="!loaded"
    persistent-hint
    :rules="[(v: string | null) => !!v || 'Bitte ein Konto wählen']"
  />
</template>

<script lang="ts" setup>
  // Which account of the Kassenbuch a direct debit collects onto (#53): its creditor data go into the SEPA file, and booking the
  // file later uses that account. With one such account it is chosen right away.
  import { computed, onMounted, ref } from 'vue'
  import { supabase } from '@/plugins/supabase'
  import { useSessionStore } from '@/stores/session'

  interface Creditor { id: string, name: string, creditor_name: string, creditor_iban: string, creditor_id: string }

  const account = defineModel<string | null>({ default: null })
  const session = useSessionStore()
  const creditors = ref<Creditor[]>([])
  const loaded = ref(false)

  const hint = computed(() => {
    const c = creditors.value.find(x => x.id === account.value)
    return c ? `${c.creditor_name} · ${c.creditor_iban.replace(/(.{4})/g, '$1 ').trim()} · ${c.creditor_id}` : ''
  })

  onMounted(async () => {
    const { data } = await supabase.rpc('sepa_creditors', { org: session.org!.id })
    creditors.value = (data ?? []) as Creditor[]
    if (!creditors.value.some(c => c.id === account.value)) {
      account.value = creditors.value.length === 1 ? creditors.value[0]!.id : null
    }
    loaded.value = true
  })
</script>
