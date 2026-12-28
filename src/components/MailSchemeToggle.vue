<template>
  <v-btn-toggle
    v-model="scheme"
    color="primary"
    data-test="mail-scheme"
    density="compact"
    divided
    mandatory
    variant="outlined"
  >
    <v-btn aria-label="Hell" icon="mdi-white-balance-sunny" value="light" />
    <v-btn aria-label="Dunkel" icon="mdi-weather-night" value="dark" />
  </v-btn-toggle>
</template>

<script lang="ts" setup>
  // Light or dark preview of a mail (#114); the preview passes its HTML through withScheme() (utils/mailScheme.ts).
  import type { MailScheme } from '@/utils/mailScheme'

  const scheme = defineModel<MailScheme>({ default: 'light' })
</script>
