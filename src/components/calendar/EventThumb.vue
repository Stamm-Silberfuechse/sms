<template>
  <v-avatar
    class="event-thumb"
    :color="url ? undefined : color"
    rounded="lg"
    :size="size"
    :variant="url ? undefined : 'tonal'"
  >
    <v-img
      v-if="url"
      cover
      :height="size"
      :src="url"
      :width="size"
    />

    <!-- date on a dark scrim, readable on any photo -->
    <div v-if="url && $slots.default" class="event-thumb__scrim"><slot /></div>

    <slot v-else />
  </v-avatar>
</template>

<script lang="ts" setup>
  // Small cover image of an event for lists; without a cover the slot is shown on a tinted avatar.
  import { ref, watchEffect } from 'vue'
  import { signedUrls } from '@/utils/storage'

  const props = withDefaults(defineProps<{ path?: string | null, size?: number, color?: string }>(), { path: null, size: 40, color: 'primary' })
  const url = ref<string | null>(null)

  watchEffect(async () => {
    const path = props.path
    url.value = path ? (await signedUrls('gallery', [path]))[path] ?? null : null
  })
</script>

<style scoped>
.event-thumb { position: relative; }
.event-thumb__scrim {
  position: absolute;
  inset: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  background: rgba(0, 0, 0, 0.45);
  color: white;
  text-align: center;
}
</style>
