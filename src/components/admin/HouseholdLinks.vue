<template>
  <div class="d-flex flex-wrap align-center ga-2">
    <v-chip
      v-for="h in households"
      :key="h.id"
      closable
      prepend-icon="mdi-home-outline"
      size="small"
      variant="outlined"
      @click:close="unlink(h)"
    >{{ h.name }}</v-chip>

    <FormDialog
      v-model="open"
      :on-submit="link"
      submit-text="Verknüpfen"
      title="Login mit einem Haushalt verknüpfen"
      @open="load"
    >
      <p class="text-body-medium mb-4">
        Der Login verwaltet dann die Kinder dieses Haushalts, ohne selbst als Mitglied eingetragen zu sein.
      </p>

      <v-autocomplete
        v-model="householdId"
        item-title="name"
        item-value="id"
        :items="options"
        label="Haushalt"
        :rules="[(v: string | null) => !!v || 'Bitte einen Haushalt wählen']"
      />

      <template #activator="{ props: activator }">
        <v-btn v-bind="activator" prepend-icon="mdi-home-plus-outline" size="small" variant="tonal">Mit Haushalt verknüpfen</v-btn>
      </template>
    </FormDialog>
  </div>
</template>

<script lang="ts" setup>
  // The households a login is linked to (it acts for their children): remove a link, or add one by choosing a household.
  import { ref } from 'vue'
  import FormDialog from '@/components/FormDialog.vue'
  import { confirm } from '@/composables/confirm'
  import { useNotify } from '@/composables/notify'
  import { supabase } from '@/plugins/supabase'
  import { useSessionStore } from '@/stores/session'
  import { api, ApiError } from '@/utils/api'

  const props = defineProps<{ email: string, accountId: string, households: Array<{ id: string, name: string }> }>()
  const emit = defineEmits<{ changed: [] }>()
  const session = useSessionStore()
  const notify = useNotify()
  const open = ref(false)
  const householdId = ref<string | null>(null)
  const options = ref<Array<{ id: string, name: string }>>([])

  async function load () {
    householdId.value = null
    const { data } = await supabase.from('households').select('id, name').eq('organization_id', session.org!.id).order('name')
    const linked = new Set(props.households.map(h => h.id))
    options.value = ((data ?? []) as Array<{ id: string, name: string }>).filter(h => !linked.has(h.id))
  }

  async function link (): Promise<boolean> {
    try {
      await api(`/admin/households/${householdId.value}/logins`, { method: 'POST', body: JSON.stringify({ email: props.email }) })
    } catch (error) {
      notify.error(error instanceof ApiError ? error.message : 'Das hat nicht geklappt.')
      return false
    }
    notify.success('Verknüpft')
    emit('changed')
    return true
  }

  async function unlink (h: { id: string, name: string }) {
    if (!(await confirm({ title: `Verknüpfung mit „${h.name}“ lösen?`, text: 'Der Login verwaltet die Kinder dieses Haushalts dann nicht mehr.', action: 'Lösen' }))) {
      return
    }
    try {
      await api(`/admin/households/${h.id}/logins/${props.accountId}`, { method: 'DELETE' })
    } catch (error) {
      notify.error(error instanceof ApiError ? error.message : 'Das hat nicht geklappt.')
      return
    }
    notify.success('Verknüpfung gelöst')
    emit('changed')
  }
</script>
