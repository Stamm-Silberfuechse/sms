<template>
  <div class="empty-state text-center pa-8">
    <v-icon class="mb-2 text-medium-emphasis" :icon="icon" size="40" />
    <div class="text-body-large text-medium-emphasis"><slot>{{ text }}</slot></div>

    <div v-if="$slots.action" class="mt-4"><slot name="action" /></div>
  </div>
</template>

<script lang="ts" setup>
  // Nothing here (yet): an icon, a sentence, optionally an action (#action slot, e.g. a button that creates the first entry).
  withDefaults(defineProps<{ text?: string, icon?: string }>(), { text: 'Noch nichts da.', icon: 'mdi-tray-remove' })
</script>
