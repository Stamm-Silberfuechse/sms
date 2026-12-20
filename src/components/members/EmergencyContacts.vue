<template>
  <v-card variant="flat">
    <v-card-item>
      <v-card-title>Notfallkontakte</v-card-title>

      <template v-if="editable" #append>
        <v-tooltip location="top" text="Kontakt hinzufügen">
          <template #activator="{ props: activator }">
            <v-btn
              aria-label="Kontakt hinzufügen"
              v-bind="activator"
              color="primary"
              data-no-tooltip
              icon="mdi-plus"
              size="small"
              variant="text"
              @click="edit(null)"
            />
          </template>
        </v-tooltip>
      </template>
    </v-card-item>

    <v-card-text v-if="contacts.length === 0" class="text-medium-emphasis">Keine Notfallkontakte eingetragen.</v-card-text>

    <v-card-text v-else class="pt-0">
      <div class="d-flex flex-column ga-3">
        <v-sheet
          v-for="c in contacts"
          :key="c.id"
          border
          class="pa-3"
          rounded="lg"
        >
          <div class="d-flex align-start">
            <div class="flex-grow-1">
              <div class="text-title-medium">{{ c.name }}</div>
              <div v-if="c.relation" class="text-body-small text-medium-emphasis">{{ c.relation }}</div>
            </div>

            <template v-if="editable">
              <v-btn
                aria-label="Bearbeiten"
                color="primary"
                icon="mdi-pencil-outline"
                size="small"
                variant="text"
                @click="edit(c)"
              />

              <v-btn
                aria-label="Löschen"
                icon="mdi-delete-outline"
                size="small"
                variant="text"
                @click="remove(c)"
              />
            </template>
          </div>

          <div class="d-flex flex-wrap ga-2 mt-2">
            <v-chip
              v-if="c.phone"
              :href="`tel:${c.phone}`"
              prepend-icon="mdi-phone-outline"
              size="small"
              variant="tonal"
            >{{ c.phone }}</v-chip>

            <v-chip
              v-if="c.email"
              :href="`mailto:${c.email}`"
              prepend-icon="mdi-email-outline"
              size="small"
              variant="tonal"
            >{{ c.email }}</v-chip>
          </div>
        </v-sheet>
      </div>
    </v-card-text>

    <FormDialog v-model="dialog" :on-submit="save" :title="draft.id ? 'Notfallkontakt bearbeiten' : 'Neuer Notfallkontakt'">
      <div class="form-grid">
        <v-text-field
          v-model="draft.name"
          :autofocus="autofocus"
          class="full"
          label="Name"
          :rules="[(v: string) => !!v?.trim() || 'Bitte ausfüllen']"
        />

        <v-combobox v-model="draft.relation" class="full" :items="relations" label="Beziehung" />
        <v-text-field v-model="draft.phone" label="Telefon" prepend-inner-icon="mdi-phone-outline" type="tel" />
        <v-text-field v-model="draft.email" label="E-Mail" prepend-inner-icon="mdi-email-outline" type="email" />
      </div>
    </FormDialog>
  </v-card>
</template>

<script lang="ts" setup>
  import type { EmergencyContact } from '@/types/db'
  import { onMounted, ref } from 'vue'
  import FormDialog from '@/components/FormDialog.vue'
  import { confirm } from '@/composables/confirm'
  import { useNotify } from '@/composables/notify'
  import { describeError, supabase } from '@/plugins/supabase'
  import { autofocus } from '@/utils/device'

  const props = defineProps<{ personId: string, organizationId: string, editable: boolean }>()

  const notify = useNotify()
  const contacts = ref<EmergencyContact[]>([])
  const dialog = ref(false)
  const draft = ref<Partial<EmergencyContact>>({})
  const relations = ['Mutter', 'Vater', 'Eltern', 'Oma', 'Opa', 'Geschwister', 'Partner/in', 'Nachbar/in']

  async function load () {
    const { data, error } = await supabase.from('emergency_contacts').select('*').eq('person_id', props.personId).order('sort')
    if (error) {
      notify.error(describeError(error))
      return
    }
    contacts.value = data as EmergencyContact[]
  }

  function edit (contact: EmergencyContact | null) {
    draft.value = contact ? { ...contact } : { name: '', relation: '', phone: '', email: '' }
    dialog.value = true
  }

  async function save (): Promise<boolean> {
    const { id, name, relation, phone, email } = draft.value
    const row = { name: name!.trim(), relation: relation ?? '', phone: phone ?? '', email: email ?? '' }
    const { error } = id
      ? await supabase.from('emergency_contacts').update(row).eq('id', id)
      : await supabase.from('emergency_contacts').insert({
        ...row, organization_id: props.organizationId, person_id: props.personId, sort: contacts.value.length,
      })
    if (error) {
      notify.error(describeError(error))
      return false
    }
    notify.success('Notfallkontakt gespeichert')
    await load()
    return true
  }

  async function remove (contact: EmergencyContact) {
    if (!(await confirm({ title: `Notfallkontakt „${contact.name}“ löschen` }))) {
      return
    }
    const { error } = await supabase.from('emergency_contacts').delete().eq('id', contact.id)
    if (error) {
      notify.error(describeError(error))
      return
    }
    notify.success('Notfallkontakt gelöscht')
    await load()
  }

  onMounted(load)
</script>
