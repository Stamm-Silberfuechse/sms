<template>
  <FormDialog
    v-model="open"
    :on-submit="save"
    :submit-text="office ? 'Speichern' : 'Anlegen'"
    :title="office ? 'Amt bearbeiten' : `Amt${groupName ? ` in „${groupName}“` : ''}`"
    @open="load"
  >
    <v-text-field
      v-model="draft.title"
      :autofocus="autofocus"
      hint="z. B. Stammesführung, Kassenwart, Kurat"
      label="Amt"
      persistent-hint
      :rules="[(v: string) => !!v?.trim() || 'Bitte ausfüllen']"
    />

    <v-autocomplete
      v-model="draft.person_id"
      class="mt-3"
      :item-title="(p: Candidate) => `${p.last_name}, ${p.first_name}`"
      item-value="id"
      :items="candidates"
      label="Person"
      :loading="loading"
      no-data-text="Niemand gefunden."
      :rules="[(v: string | null) => !!v || 'Bitte eine Person wählen']"
    />

    <template v-if="office" #actions-start>
      <v-btn color="error" prepend-icon="mdi-delete-outline" variant="text" @click="remove">Entfernen</v-btn>
    </template>
  </FormDialog>
</template>

<script lang="ts" setup>
  import type { OfficeRow } from '@/utils/orgchart'
  import { ref } from 'vue'
  import FormDialog from '@/components/FormDialog.vue'
  import { confirm } from '@/composables/confirm'
  import { useNotify } from '@/composables/notify'
  import { describeError, supabase } from '@/plugins/supabase'
  import { useSessionStore } from '@/stores/session'
  import { autofocus } from '@/utils/device'

  interface Candidate { id: string, first_name: string, last_name: string }

  const open = defineModel<boolean>({ required: true })
  const props = defineProps<{ office?: OfficeRow | null, groupId?: string | null, groupName?: string }>()
  const emit = defineEmits<{ saved: [] }>()

  const session = useSessionStore()
  const notify = useNotify()
  const draft = ref({ title: '', person_id: null as string | null })
  const candidates = ref<Candidate[]>([])
  const loading = ref(false)

  async function load () {
    draft.value = { title: props.office?.title ?? '', person_id: props.office?.person_id ?? null }
    loading.value = true
    const { data } = await supabase.from('persons').select('id, first_name, last_name').eq('organization_id', session.org!.id).neq('status', 'former').order('last_name')
    loading.value = false
    candidates.value = (data ?? []) as Candidate[]
    // a person that may not be listed (rights) is still the one chosen
    const current = props.office
    if (current && !candidates.value.some(c => c.id === current.person_id)) {
      candidates.value.push({ id: current.person_id, first_name: current.first_name, last_name: current.last_name })
    }
  }

  async function save (): Promise<boolean> {
    const row = { title: draft.value.title.trim(), person_id: draft.value.person_id }
    const { error } = props.office
      ? await supabase.from('org_positions').update(row).eq('id', props.office.id)
      : await supabase.from('org_positions').insert({ ...row, organization_id: session.org!.id, group_id: props.groupId ?? null })
    if (error) {
      notify.error(describeError(error))
      return false
    }
    notify.success('Gespeichert')
    emit('saved')
    return true
  }

  async function remove () {
    if (!props.office || !(await confirm({ title: `Amt „${props.office.title}“ entfernen`, text: 'Die Person bleibt erhalten, nur das Amt im Organigramm entfällt.' }))) {
      return
    }
    const { error } = await supabase.from('org_positions').delete().eq('id', props.office.id)
    if (error) {
      notify.error(describeError(error))
      return
    }
    notify.success('Amt entfernt')
    open.value = false
    emit('saved')
  }
</script>
