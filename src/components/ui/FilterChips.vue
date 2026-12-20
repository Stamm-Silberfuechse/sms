<template>
  <v-chip-group
    v-model="model"
    column
    :mandatory="mandatory"
    :multiple="multiple"
    selected-class="text-primary"
  >
    <v-chip
      v-for="i in items"
      :key="i.value"
      filter
      :value="i.value"
      variant="outlined"
    >
      {{ i.title }}
    </v-chip>
  </v-chip-group>
</template>

<script lang="ts" setup>
  // Filter chips: one look for "Aktiv / Alle" style choices. Single choice by default (`mandatory`: one is always on), or `multiple`.
  withDefaults(defineProps<{
    items: Array<{ title: string, value: string }>
    multiple?: boolean
    mandatory?: boolean
  }>(), { multiple: false, mandatory: false })

  const model = defineModel<any>()
</script>
