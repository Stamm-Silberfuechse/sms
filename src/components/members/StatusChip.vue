<template>
  <v-chip :color="STATUS_LABELS[status].color" size="small" variant="tonal">{{ STATUS_LABELS[status].label }}</v-chip>
</template>

<script lang="ts" setup>
  import type { PersonStatus } from '@/types/db'
  import { STATUS_LABELS } from '@/types/db'

  defineProps<{ status: PersonStatus }>()
</script>
