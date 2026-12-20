<template>
  <v-avatar v-if="url" :size="size">
    <v-img :alt="name" cover :src="url" />
  </v-avatar>

  <v-icon v-else :color="color" icon="mdi-circle" :size="Math.min(size, 12)" />
</template>

<script lang="ts" setup>
  // The profile picture of a group; without one a dot in the group's color.
  import { ref, watch } from 'vue'
  import { variantPath } from '@/utils/images'
  import { signedUrls } from '@/utils/storage'

  const props = withDefaults(defineProps<{ name: string, photoPath?: string | null, color?: string, size?: number }>(), { photoPath: null, color: undefined, size: 24 })

  const url = ref<string | null>(null)

  // small ones load the small copy; older uploads fall back to the original
  watch(() => [props.photoPath, props.size] as const, async ([path, size]) => {
    if (!path) {
      url.value = null
      return
    }
    const small = size <= 64 ? variantPath(path, 'sm') : null
    url.value = (small && (await signedUrls('avatars', [small]))[small]) || (await signedUrls('avatars', [path]))[path] || null
  }, { immediate: true })
</script>
