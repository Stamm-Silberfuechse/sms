<template>
  <FormDialog
    v-model="open"
    :max-width="640"
    :on-submit="save"
    :title="`${title} bearbeiten`"
    @open="reset"
  >
    <template #activator="{ props: activator }">
      <v-tooltip location="top" :text="`${title} bearbeiten`">
        <template #activator="{ props: tip }">
          <v-btn
            v-bind="{ ...activator, ...tip }"
            :aria-label="`${title} bearbeiten`"
            color="primary"
            data-no-tooltip
            icon="mdi-pencil-outline"
            size="small"
            variant="text"
          />
        </template>
      </v-tooltip>
    </template>

    <slot name="prepend" :values="values" />

    <div class="form-grid">
      <template v-for="group in groups" :key="group.title ?? 'main'">
        <div v-if="group.title" class="form-section-title full">{{ group.title }}</div>

        <FieldInput
          v-for="field in group.fields"
          :key="field.key"
          v-model="values[field.key]"
          :class="{ full: field.type === 'textarea' }"
          :field="field"
        />
      </template>
    </div>
  </FormDialog>
</template>

<script lang="ts" setup>
  import type { EditableField } from '@/types/fields'
  import { ref } from 'vue'
  import FormDialog from '@/components/FormDialog.vue'
  import { useDraft } from '@/composables/draft'
  import FieldInput from './FieldInput.vue'

  const props = defineProps<{
    title: string
    groups: Array<{ title?: string, fields: EditableField[] }>
    initial: Record<string, unknown>
    /** saves the values; resolves to true when done (the dialog closes) */
    onSave: (values: Record<string, unknown>) => Promise<boolean>
  }>()

  const open = ref(false)
  const { draft: values, reset } = useDraft(open, () => props.initial, (initial): Record<string, unknown> => ({ ...initial }))

  function save () {
    // empty inputs are stored as null, not as ""
    return props.onSave(Object.fromEntries(Object.entries(values.value).map(([k, v]) => [k, v === '' ? null : v])))
  }
</script>
