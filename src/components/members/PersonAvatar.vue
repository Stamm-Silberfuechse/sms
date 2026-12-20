<template>
  <v-avatar :color="url ? undefined : color" :size="size" :variant="url ? 'flat' : 'tonal'">
    <v-img v-if="url" :alt="`${firstName} ${lastName}`" cover :src="url" />
    <span v-else :class="size > 48 ? 'text-headline-small' : 'text-body-medium'">{{ initials }}</span>
  </v-avatar>
</template>

<script lang="ts" setup>
  import { computed, ref, watch } from 'vue'
  import { variantPath } from '@/utils/images'
  import { signedUrls } from '@/utils/storage'

  const props = withDefaults(defineProps<{
    firstName: string
    lastName: string
    /** storage path in bucket "avatars"; initials without one */
    photoPath?: string | null
    size?: number
    color?: string
  }>(), { size: 36, color: 'primary', photoPath: null })

  const url = ref<string | null>(null)
  const initials = computed(() => `${props.firstName[0] ?? ''}${props.lastName[0] ?? ''}`.toUpperCase())

  // signed URLs are cached and batched per bucket (utils/storage), so lists stay cheap
  // small ones (up to 64 px, so 128 px on sharp screens) load the small copy; older uploads fall back to the original
  watch(() => [props.photoPath, props.size] as const, async ([path, size]) => {
    if (!path) {
      url.value = null
      return
    }
    const small = size <= 64 ? variantPath(path, 'sm') : null
    url.value = (small && (await signedUrls('avatars', [small]))[small]) || (await signedUrls('avatars', [path]))[path] || null
  }, { immediate: true })
</script>
