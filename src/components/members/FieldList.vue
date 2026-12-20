<template>
  <v-list density="compact">
    <v-list-item v-for="field in fields" :key="field.key" class="px-0">
      <v-list-item-subtitle>{{ field.label }}</v-list-item-subtitle>

      <v-list-item-title class="text-wrap">
        <span v-if="isEmpty(values[field.key])" class="text-disabled">–</span>
        <span v-else>{{ display(field, values[field.key]) }}</span>
      </v-list-item-title>
    </v-list-item>
  </v-list>
</template>

<script lang="ts" setup>
  import type { FieldDefinition } from '@/types/db'
  import { formatDate } from '@/utils/format'

  defineProps<{
    fields: Array<Pick<FieldDefinition, 'key' | 'label' | 'type'>>
    values: Record<string, unknown>
  }>()

  function isEmpty (v: unknown) {
    return [null, undefined, ''].includes(v as string | null | undefined)
  }

  function display (field: Pick<FieldDefinition, 'type'>, v: unknown): string {
    if (field.type === 'boolean') {
      return v ? 'Ja' : 'Nein'
    }
    if (field.type === 'date' && typeof v === 'string') {
      return formatDate(v)
    }
    return String(v)
  }
</script>
