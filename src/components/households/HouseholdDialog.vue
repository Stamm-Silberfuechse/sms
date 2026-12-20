<template>
  <SectionEditDialog
    v-if="household"
    :groups="[{ fields }]"
    :initial="{ ...household }"
    :on-save="save"
    title="Haushalt"
  >
    <template #prepend="{ values }">
      <PlaceSearch class="mb-4" label="Adresse suchen" @place="p => applyPlace(values, p)" />
    </template>
  </SectionEditDialog>

  <FormDialog
    v-else
    v-model="open"
    :on-submit="create"
    submit-text="Anlegen"
    title="Haushalt anlegen"
    @open="reset"
  >
    <template #activator="{ props: activator }">
      <v-btn v-bind="activator" color="primary" prepend-icon="mdi-plus" variant="flat">Haushalt anlegen</v-btn>
    </template>

    <PlaceSearch class="mb-4" label="Adresse suchen" @place="p => applyPlace(draft, p)" />

    <div class="form-grid">
      <v-text-field v-model="draft.name" class="full" label="Bezeichnung" :rules="[(v: string) => !!v?.trim() || 'Bitte ausfüllen']" />
      <v-text-field v-model="draft.street" class="full" label="Straße und Hausnummer" />
      <v-text-field v-model="draft.zip" label="PLZ" />
      <v-text-field v-model="draft.city" label="Ort" />
      <v-text-field v-model="draft.phone" label="Telefon" type="tel" />
      <v-text-field v-model="draft.email" label="E-Mail" type="email" />
    </div>
  </FormDialog>
</template>

<script lang="ts" setup>
  // Edit a household (with `household`) or create a new one (without; shows its own "Haushalt anlegen" button).
  import type { Household } from '@/types/db'
  import type { EditableField } from '@/types/fields'
  import type { Place } from '@/utils/geo'
  import { ref } from 'vue'
  import FormDialog from '@/components/FormDialog.vue'
  import PlaceSearch from '@/components/map/PlaceSearch.vue'
  import SectionEditDialog from '@/components/members/SectionEditDialog.vue'
  import { useNotify } from '@/composables/notify'
  import { describeError, supabase } from '@/plugins/supabase'

  const props = defineProps<{ household?: Household, organizationId: string }>()
  const emit = defineEmits<{ changed: [], created: [id: string] }>()
  const notify = useNotify()

  function text (key: string, label: string, type: EditableField['type'] = 'text'): EditableField {
    return { key, label, type, options: [], required: false }
  }
  const fields: EditableField[] = [
    { ...text('name', 'Bezeichnung'), required: true },
    text('street', 'Straße und Hausnummer'),
    text('zip', 'PLZ'),
    text('city', 'Ort'),
    text('phone', 'Telefon', 'tel'),
    text('email', 'E-Mail', 'email'),
  ]

  function applyPlace (values: Record<string, unknown>, place: Place) {
    Object.assign(values, {
      street: place.street, zip: place.zip, city: place.city, country: place.country || 'DE', lat: place.lat, lon: place.lon,
    })
  }

  async function save (values: Record<string, unknown>): Promise<boolean> {
    const row: Record<string, unknown> = Object.fromEntries(fields.map(f => [f.key, values[f.key] ?? '']))
    // a picked address brings its point; typed changes drop the old one (in the database)
    if (typeof values.lat === 'number' && typeof values.lon === 'number') {
      Object.assign(row, { lat: values.lat, lon: values.lon, country: values.country || 'DE' })
    }
    const { error } = await supabase.from('households').update(row).eq('id', props.household!.id)
    if (error) {
      notify.error(describeError(error))
      return false
    }
    notify.success('Haushalt gespeichert')
    emit('changed')
    return true
  }

  const open = ref(false)
  const draft = ref<Record<string, unknown>>({})

  function reset () {
    draft.value = { name: '', street: '', zip: '', city: '', phone: '', email: '' }
  }

  async function create (): Promise<boolean> {
    const d = draft.value
    const { data, error } = await supabase.from('households')
      .insert({ ...d, name: String(d.name).trim(), organization_id: props.organizationId })
      .select('id')
      .single()
    if (error) {
      notify.error(describeError(error))
      return false
    }
    notify.success('Haushalt angelegt')
    emit('created', data.id)
    return true
  }
</script>
