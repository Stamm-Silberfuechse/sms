<template>
  <v-switch
    v-if="field.type === 'boolean'"
    hide-details
    :label="field.label"
    :model-value="!!model"
    @update:model-value="model = !!$event"
  />

  <v-select
    v-else-if="field.type === 'select'"
    :clearable="!field.required"
    :items="field.items ?? field.options"
    :label="field.label"
    :model-value="asText"
    :rules="rules"
    @update:model-value="model = $event"
  />

  <v-textarea
    v-else-if="field.type === 'textarea'"
    auto-grow
    :label="field.label"
    :model-value="asText"
    rows="2"
    :rules="rules"
    @update:model-value="model = $event"
  />

  <v-date-input
    v-else-if="field.type === 'date'"
    clearable
    :label="field.label"
    :model-value="asDate"
    :rules="rules"
    @update:model-value="setDate"
  />

  <v-text-field
    v-else-if="field.readonly"
    :hint="field.hint"
    :label="field.label"
    :model-value="asValue ?? '–'"
    persistent-hint
    prepend-inner-icon="mdi-lock-outline"
    readonly
  />

  <v-text-field
    v-else
    :label="field.label"
    :model-value="asValue"
    :rules="rules"
    :type="inputType"
    @update:model-value="model = field.type === 'number' && $event !== '' ? Number($event) : $event"
  />
</template>

<script lang="ts" setup>
  import type { EditableField } from '@/types/fields'
  import { format, parseISO } from 'date-fns'
  import { computed } from 'vue'

  const props = defineProps<{ field: EditableField }>()
  const model = defineModel<unknown>()

  // the stored value, typed for the inputs
  const asText = computed(() => typeof model.value === 'string' ? model.value : null)
  const asValue = computed(() => typeof model.value === 'string' || typeof model.value === 'number' ? model.value : null)

  // dates are stored as "yyyy-MM-dd"
  const asDate = computed(() => typeof model.value === 'string' && model.value ? parseISO(model.value) : null)
  function setDate (d: unknown) {
    model.value = d instanceof Date ? format(d, 'yyyy-MM-dd') : null
  }

  const inputType = computed(() => ({ number: 'number', email: 'email', tel: 'tel' } as Record<string, string>)[props.field.type] ?? 'text')

  const rules = computed(() => props.field.required
    ? [(v: unknown) => (v !== null && v !== undefined && v !== '') || `${props.field.label} fehlt`]
    : [])
</script>
