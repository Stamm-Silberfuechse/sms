<template>
  <v-img
    v-if="url"
    :alt="`Gruppenbild ${name}`"
    aspect-ratio="3"
    cover
    data-test="group-banner"
    :src="url"
  />
</template>

<script lang="ts" setup>
  // The group picture (wide) at the top of a group's page.
  import { ref, watch } from 'vue'
  import { signedUrls } from '@/utils/storage'

  const props = defineProps<{ name: string, path?: string | null }>()

  const url = ref<string | null>(null)
  watch(() => props.path, async path => {
    url.value = path ? (await signedUrls('avatars', [path]))[path] ?? null : null
  }, { immediate: true })
</script>
