<template>
  <FormDialog
    v-model="open"
    :on-submit="save"
    submit-text="Anlegen"
    title="Neue Person"
    @open="reset"
  >
    <template #activator="{ props }">
      <v-btn v-bind="props" color="primary" prepend-icon="mdi-account-plus-outline">Anlegen</v-btn>
    </template>

    <div class="form-grid">
      <v-text-field v-model="person.first_name" :autofocus="autofocus" label="Vorname" :rules="[required]" />
      <v-text-field v-model="person.last_name" label="Nachname" :rules="[required]" />
      <v-date-input v-model="birthday" clearable label="Geburtstag" />
      <v-select v-model="person.status" :items="statusItems" label="Status" />

      <GroupSelect
        v-model="groupId"
        class="full"
        clearable
        label="Gruppe"
        :multiple="false"
      />
    </div>
  </FormDialog>
</template>

<script lang="ts" setup>
  import type { PersonStatus } from '@/types/db'
  import { format } from 'date-fns'
  import { reactive, ref } from 'vue'
  import FormDialog from '@/components/FormDialog.vue'
  import GroupSelect from '@/components/groups/GroupSelect.vue'
  import { useNotify } from '@/composables/notify'
  import { describeError, supabase } from '@/plugins/supabase'
  import { useSessionStore } from '@/stores/session'
  import { STATUS_LABELS } from '@/types/db'
  import { autofocus } from '@/utils/device'

  const emit = defineEmits<{ created: [id: string] }>()

  const session = useSessionStore()
  const notify = useNotify()

  const open = ref(false)
  const person = reactive({ first_name: '', last_name: '', status: 'active' as PersonStatus })
  const birthday = ref<Date | null>(null)
  const groupId = ref<string | null>(null)

  const statusItems = Object.entries(STATUS_LABELS).map(([value, { label }]) => ({ value, title: label }))
  const required = (v: string) => !!v?.trim() || 'Bitte ausfüllen'

  function reset () {
    Object.assign(person, { first_name: '', last_name: '', status: 'active' })
    birthday.value = null
    groupId.value = null
  }

  async function save (): Promise<boolean> {
    const orgId = session.org!.id
    const { data, error } = await supabase.from('persons')
      .insert({
        ...person, first_name: person.first_name.trim(), last_name: person.last_name.trim(),
        birthday: birthday.value ? format(birthday.value, 'yyyy-MM-dd') : null, organization_id: orgId,
      })
      .select('id')
      .single()
    if (error) {
      notify.error(describeError(error))
      return false
    }
    if (groupId.value) {
      const res = await supabase.from('group_memberships')
        .insert({ organization_id: orgId, group_id: groupId.value, person_id: data.id })
      if (res.error) {
        notify.error(`Angelegt, aber nicht der Gruppe zugeordnet: ${describeError(res.error)}`)
      }
    }
    notify.success(`${person.first_name} ${person.last_name} angelegt`)
    emit('created', data.id)
    return true
  }
</script>
