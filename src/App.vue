<template>
  <router-view />
  <v-snackbar-queue v-model="notifications" location="bottom right" />
  <ConfirmDialog />
  <MfaDialog />
  <GlobalTooltip />
</template>

<script lang="ts" setup>
  import ConfirmDialog from '@/components/ConfirmDialog.vue'
  import GlobalTooltip from '@/components/GlobalTooltip.vue'
  import MfaDialog from '@/components/MfaDialog.vue'
  import { notifications } from '@/composables/notify'
</script>
