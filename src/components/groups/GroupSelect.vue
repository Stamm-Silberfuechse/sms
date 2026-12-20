<template>
  <v-select
    v-model="model"
    :closable-chips="multiple && closableChips"
    item-title="name"
    item-value="id"
    :items="organization.flatGroups"
    :label="label"
    :multiple="multiple"
  >
    <template #selection="{ item }">
      <v-chip
        v-if="multiple"
        class="mr-1"
        :closable="closableChips"
        :color="organization.groupColor(item)"
        size="small"
        variant="flat"
        @click:close="remove(item.id)"
      >{{ item.name }}</v-chip>

      <span v-else class="d-inline-flex align-center">
        <v-icon class="mr-2" :color="organization.groupColor(item)" icon="mdi-circle" size="x-small" />
        {{ item.name }}
      </span>
    </template>

    <template #item="{ props: itemProps, item }">
      <v-list-item v-bind="itemProps" :style="{ paddingInlineStart: `${16 + item.depth * 16}px` }">
        <template #prepend="{ isSelected }">
          <v-checkbox-btn v-if="multiple" class="mr-2" :model-value="isSelected" tabindex="-1" />

          <v-icon class="mr-3" :color="organization.groupColor(item)" icon="mdi-circle" size="x-small" />
        </template>
      </v-list-item>
    </template>
  </v-select>
</template>

<script lang="ts" setup>
  // Choice of groups: chips and list entries in the group's color, the list indented like the group tree.
  // Several groups by default (string[]); `:multiple="false"` picks one (string | null). Other props (items, clearable, hint ...) go to the v-select.
  import { useOrganizationStore } from '@/stores/organization'

  const model = defineModel<string[] | string | null>({ required: true })
  withDefaults(defineProps<{ label?: string, closableChips?: boolean, multiple?: boolean }>(), { multiple: true })

  const organization = useOrganizationStore()

  function remove (id: string) {
    model.value = (model.value as string[]).filter(g => g !== id)
  }
</script>
