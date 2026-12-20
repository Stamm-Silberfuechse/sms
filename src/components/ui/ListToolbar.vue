<template>
  <div class="list-toolbar d-flex flex-wrap align-center ga-3 pa-4">
    <slot name="search" />

    <div v-if="$slots.filters" class="d-flex flex-wrap align-center ga-2">
      <slot name="filters" />
    </div>

    <v-spacer />

    <div v-if="$slots.actions" class="d-flex flex-wrap align-center ga-2">
      <slot name="actions" />
    </div>
  </div>
</template>

<script lang="ts" setup>
  // The bar above a list or table: search first (and widest), filters after it, actions at the end; it wraps on phones.
  //   <ListToolbar>
  //     <template #search><SearchField v-model="search" /></template>
  //     <template #filters><FilterChips v-model="status" :items="…" /></template>
  //     <template #actions><v-btn …>Exportieren</v-btn></template>
  //   </ListToolbar>
</script>
