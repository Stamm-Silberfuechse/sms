<template>
  <v-text-field
    v-model="model"
    :aria-label="ariaLabel ?? placeholder"
    class="search-field"
    :class="{ 'search-field--block': block }"
    clearable
    density="compact"
    hide-details
    :placeholder="placeholder"
    prepend-inner-icon="mdi-magnify"
    variant="outlined"
  />
</template>

<script lang="ts" setup>
  // THE search field. One look everywhere: compact, outlined, a magnifier, a placeholder (no label), a clear button, 320 px wide on
  // desktop and full width on phones. `block` fills its container instead (grids, popovers). The search itself is yours: filter with
  // `matchesQuery()` from utils/search.ts, not with Vuetify's `filter-keys`.
  withDefaults(defineProps<{ placeholder?: string, ariaLabel?: string, block?: boolean }>(), { placeholder: 'Suchen', ariaLabel: undefined, block: false })

  const model = defineModel<string | null>({ default: '' })
</script>

<style scoped>
.search-field {
  width: 100%;
  max-width: 320px;
  flex: 0 1 320px;
}
.search-field--block {
  max-width: none;
  flex: 1 1 auto;
}
</style>
