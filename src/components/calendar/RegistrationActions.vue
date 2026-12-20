<template>
  <v-menu>
    <template #activator="{ props }">
      <v-btn
        v-bind="props"
        aria-label="Mehr"
        icon="mdi-dots-vertical"
        size="small"
        variant="text"
      />
    </template>

    <v-list density="compact">
      <v-list-item
        v-for="s in STATUSES.filter(s => s !== registration.status)"
        :key="s"
        :prepend-icon="STATUS_ICONS[s]"
        :title="`Status: ${STATUS_LABELS[s]}`"
        @click="emit('status', s)"
      />

      <v-list-item
        v-if="canTakeOver && !registration.person_id"
        prepend-icon="mdi-account-arrow-right-outline"
        title="Als Mitglied übernehmen"
        @click="emit('take-over')"
      />

      <v-list-item prepend-icon="mdi-delete-outline" title="Löschen" @click="emit('remove')" />
    </v-list>
  </v-menu>
</template>

<script lang="ts" setup>
  import type { EventRegistration, RegistrationStatus } from '@/types/db'
  import { STATUS_ICONS, STATUS_LABELS } from '@/utils/registrations'

  defineProps<{ registration: Pick<EventRegistration, 'status' | 'person_id'>, canTakeOver: boolean }>()
  const emit = defineEmits<{ 'status': [status: RegistrationStatus], 'take-over': [], 'remove': [] }>()

  const STATUSES: RegistrationStatus[] = ['registered', 'cancelled']
</script>
