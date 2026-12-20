<template>
  <v-card variant="flat">
    <div class="pa-4 d-flex flex-wrap align-center ga-3">
      <p class="text-body-medium text-medium-emphasis mb-0">Überkategorien wie Material, Versicherung, Mitgliedsbeiträge oder Zuschüsse.</p>
      <v-spacer />

      <v-btn
        v-if="canWrite"
        color="primary"
        prepend-icon="mdi-plus"
        variant="flat"
        @click="edit(null)"
      >Kategorie anlegen</v-btn>
    </div>

    <v-data-table
      density="comfortable"
      :headers="headers"
      :items="items"
      :loading="loading"
      loading-text="Lädt …"
      no-data-text="Noch keine Kategorie angelegt"
    >
      <template #[`item.name`]="{ item }">
        {{ item.name }}
        <v-chip v-if="!item.active" class="ml-2" size="x-small" variant="tonal">inaktiv</v-chip>
      </template>

      <template #[`item.actions`]="{ item }">
        <v-btn
          v-if="canWrite"
          aria-label="Kategorie bearbeiten"
          icon="mdi-pencil-outline"
          size="small"
          variant="text"
          @click="edit(item)"
        />
      </template>
    </v-data-table>

    <FormDialog v-model="open" :max-width="480" :on-submit="save" :title="draft.id ? 'Kategorie bearbeiten' : 'Kategorie anlegen'">
      <v-text-field v-model="draft.name" label="Name" :rules="[(v: string) => !!v?.trim() || 'Bitte ausfüllen']" />
      <v-switch v-model="draft.active" hide-details label="Aktiv" />
    </FormDialog>
  </v-card>
</template>

<script lang="ts" setup>
  import type { LedgerCategory } from '@/types/db'
  // The top categories of the cash book (ledger_categories).
  import { computed, onMounted, reactive, ref } from 'vue'
  import FormDialog from '@/components/FormDialog.vue'
  import { useNotify } from '@/composables/notify'
  import { describeError, supabase } from '@/plugins/supabase'
  import { useSessionStore } from '@/stores/session'

  const session = useSessionStore()
  const notify = useNotify()
  const canWrite = computed(() => session.can('ledger.write'))
  const headers = [
    { title: 'Name', key: 'name' },
    { title: '', key: 'actions', sortable: false, align: 'end' as const },
  ]
  const items = ref<LedgerCategory[]>([])
  const loading = ref(true)
  const open = ref(false)
  const draft = reactive({ id: '', name: '', active: true })

  async function load () {
    const { data } = await supabase.from('ledger_categories').select('*').eq('organization_id', session.org!.id).order('sort').order('name')
    items.value = (data ?? []) as LedgerCategory[]
    loading.value = false
  }
  onMounted(load)

  function edit (c: LedgerCategory | null) {
    Object.assign(draft, c ? { id: c.id, name: c.name, active: c.active } : { id: '', name: '', active: true })
    open.value = true
  }

  async function save () {
    const row = { organization_id: session.org!.id, name: draft.name.trim(), active: draft.active }
    const { error } = draft.id
      ? await supabase.from('ledger_categories').update(row).eq('id', draft.id)
      : await supabase.from('ledger_categories').insert(row)
    if (error) {
      notify.error(error.code === '23505' ? 'Eine Kategorie mit diesem Namen gibt es schon' : describeError(error))
      return false
    }
    notify.success('Gespeichert')
    await load()
    return true
  }
</script>
