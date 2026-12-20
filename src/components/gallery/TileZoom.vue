<template>
  <div class="d-flex align-center">
    <v-btn
      aria-label="Kleinere Vorschaubilder"
      :disabled="tile <= min"
      icon="mdi-magnify-minus-outline"
      size="small"
      variant="text"
      @click="step(-1)"
    />

    <v-btn
      aria-label="Größere Vorschaubilder"
      :disabled="tile >= max"
      icon="mdi-magnify-plus-outline"
      size="small"
      variant="text"
      @click="step(1)"
    />
  </div>
</template>

<script lang="ts" setup>
  import { useTileSize } from '@/composables/tileSize'

  const { tile, step, min, max } = useTileSize()
</script>
