<template>
  <v-app-bar elevation="0">
    <v-btn
      v-if="back"
      aria-label="Zurück"
      class="ml-1"
      icon="mdi-arrow-left"
      :to="back"
      variant="text"
    />

    <img
      v-else
      alt=""
      class="ml-4"
      height="35"
      :src="logo"
      width="35"
    >

    <span v-if="!back || !mobile" class="font-nistra offline-title ml-3">{{ config.title }}</span>

    <v-chip
      class="ml-3"
      :color="online ? 'success' : 'warning'"
      data-test="offline-chip"
      label
      :prepend-icon="online ? 'mdi-wifi' : 'mdi-wifi-off'"
      size="small"
      variant="tonal"
    >{{ online ? 'Verbunden' : 'Offline' }}</v-chip>

    <v-spacer />

    <slot />
  </v-app-bar>
</template>

<script lang="ts" setup>
  // App bar of the pages that work without the server (#283/#284): no menu, no search, only what works offline.
  import type { RouteLocationRaw } from 'vue-router'
  import { computed } from 'vue'
  import { useDisplay, useTheme } from 'vuetify'
  import { online } from '@/composables/connection'
  import { useConfig } from '@/config'

  defineProps<{ back?: RouteLocationRaw }>()

  const config = useConfig()
  const theme = useTheme()
  const { xs: mobile } = useDisplay()
  const logo = computed(() => (theme.global.current.value.dark ? '/logo_rot_light.svg' : '/logo_rot.svg'))
</script>

<style scoped>
.offline-title {
  font-size: 30px;
  line-height: 1;
  transform: translateY(0.37em);
}
</style>
