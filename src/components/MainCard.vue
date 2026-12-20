<template>
  <v-card class="text-center py-4 py-sm-6" hover :to="to" variant="flat">
    <v-icon :icon="icon" :size="xs ? 36 : 48" />
    <v-card-title class="text-body-large text-sm-title-large">{{ title }}</v-card-title>
  </v-card>
</template>

<script lang="ts" setup>
  import type { RouteLocationRaw } from 'vue-router'
  import { useDisplay } from 'vuetify'

  defineProps<{ title: string, icon: string, to: RouteLocationRaw }>()
  const { xs } = useDisplay()
</script>
