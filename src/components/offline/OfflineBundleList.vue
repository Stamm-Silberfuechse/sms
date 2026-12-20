<template>
  <v-card data-test="offline-bundles" variant="flat">
    <v-card-item prepend-icon="mdi-briefcase-variant-outline" title="Fahrtenmappen auf diesem Gerät">
      <v-card-subtitle class="text-wrap">Verschlüsselt, nur mit deinem Passkey zu öffnen, auch ohne Internet.</v-card-subtitle>
    </v-card-item>

    <v-list lines="two">
      <v-list-item
        v-for="r in offline.list"
        :key="r.id"
        :data-test="`offline-bundle-${r.eventId}`"
        prepend-icon="mdi-lock-outline"
        :subtitle="`${formatRange({ starts_at: r.startsAt, ends_at: r.endsAt, all_day: r.allDay })} · ${r.persons} Personen · bis ${formatDateTime(r.validUntil)}`"
        :title="r.title"
        :to="{ name: 'offline-bundle', params: { id: r.id } }"
      />

      <v-list-item
        v-if="offline.loaded && offline.list.length === 0"
        class="text-medium-emphasis"
        data-test="offline-bundles-empty"
        title="Keine Fahrtenmappe auf diesem Gerät."
      >
        <v-list-item-subtitle class="text-wrap">
          Die Leitung der Gruppen eines Termins speichert sie vom Tag vor dem Termin an auf der Seite des Termins („Für unterwegs
          speichern“).
        </v-list-item-subtitle>
      </v-list-item>
    </v-list>
  </v-card>
</template>

<script lang="ts" setup>
  // The Fahrtenmappen of the last login on this device (#284): only what is readable without the passkey.
  import { onMounted } from 'vue'
  import { useOfflineStore } from '@/stores/offline'
  import { formatRange } from '@/utils/events'
  import { formatDateTime } from '@/utils/format'

  const offline = useOfflineStore()

  onMounted(() => offline.load())
</script>
