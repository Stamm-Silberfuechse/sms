<template>
  <v-autocomplete
    v-model="model"
    auto-select-first
    :clearable="clearable"
    :hint="hint"
    :items="items"
    :label="label"
    :persistent-hint="!!hint"
  >
    <template #selection="{ item }">
      <v-icon class="mr-2" :color="item.value" icon="mdi-circle" size="16" />{{ item.title }}
    </template>

    <template #item="{ props: itemProps, item }">
      <v-list-item v-bind="itemProps">
        <template #prepend><v-icon :color="item.value" icon="mdi-circle" size="16" /></template>
      </v-list-item>
    </template>

    <template v-if="session.can('org.admin')" #append-item>
      <v-divider class="my-1" />

      <v-list-item
        prepend-icon="mdi-palette-outline"
        subtitle="Verwaltung → Organisation → Farben"
        title="Farben verwalten"
        :to="{ name: 'admin-organization', query: { tab: 'colors' } }"
      />
    </template>
  </v-autocomplete>
</template>

<script lang="ts" setup>
  // A color from the organization's palette (stored as its theme color name, so it follows light and dark mode).
  // A color stored before the palette existed stays selectable as it is.
  import { computed } from 'vue'
  import { useOrganizationStore } from '@/stores/organization'
  import { useSessionStore } from '@/stores/session'

  defineProps<{ label: string, hint?: string, clearable?: boolean }>()
  const model = defineModel<string | null | undefined>()

  const organization = useOrganizationStore()
  const session = useSessionStore()

  const items = computed(() => {
    const list = organization.colorItems
    return model.value && !list.some(i => i.value === model.value)
      ? [...list, { title: `${model.value} (nicht in der Palette)`, value: model.value }]
      : list
  })
</script>
