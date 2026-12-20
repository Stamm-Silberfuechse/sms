<template>
  <v-alert
    v-if="offline.outbox.length > 0"
    class="ma-4 mb-0"
    data-test="outbox-banner"
    density="compact"
    icon="mdi-tray-arrow-up"
    :type="failed.length > 0 ? 'error' : 'info'"
    variant="tonal"
  >
    <div class="d-flex flex-wrap align-center ga-2">
      <span class="flex-grow-1" data-test="outbox-count">
        {{ offline.outbox.length === 1 ? '1 Änderung' : `${offline.outbox.length} Änderungen` }} aus der Fahrtenmappe
        {{ online ? 'noch nicht gesendet' : 'warten auf eine Verbindung' }}.
      </span>

      <v-btn
        v-if="online && !offline.unlocked"
        data-test="outbox-unlock"
        :loading="busy"
        prepend-icon="mdi-fingerprint"
        size="small"
        variant="text"
        @click="unlockAndSend"
      >Entsperren und senden</v-btn>

      <v-btn
        v-else-if="online"
        data-test="outbox-send"
        :loading="busy || offline.flushing"
        prepend-icon="mdi-send-outline"
        size="small"
        variant="text"
        @click="send"
      >Jetzt senden</v-btn>
    </div>

    <div v-for="f in failed" :key="f.id" class="d-flex align-center ga-2 mt-1 text-body-small" data-test="outbox-error">
      <span class="flex-grow-1">{{ f.error }}</span>
      <v-btn size="x-small" text="Verwerfen" variant="text" @click="discard(f.id)" />
    </div>

    <div v-if="error" class="text-body-small mt-1">{{ error }}</div>
  </v-alert>
</template>

<script lang="ts" setup>
  // Changes made offline in a Fahrtenmappe (#285) that the server has not got yet. They are sent by themselves once there is a
  // connection and the Fahrtenmappe is unlocked; locked, the passkey is needed first (the entries are encrypted with it).
  import { computed, ref } from 'vue'
  import { confirm } from '@/composables/confirm'
  import { online } from '@/composables/connection'
  import { useOfflineStore } from '@/stores/offline'

  const offline = useOfflineStore()
  const busy = ref(false)
  const error = ref('')
  const failed = computed(() => offline.outbox.filter(o => o.error))

  async function send () {
    busy.value = true
    error.value = ''
    try {
      await offline.flush()
    } finally {
      busy.value = false
    }
  }

  async function unlockAndSend () {
    busy.value = true
    error.value = ''
    try {
      await offline.unlock()
      await offline.flush()
    } catch (error_) {
      error.value = error_ instanceof Error ? error_.message : String(error_)
    } finally {
      busy.value = false
    }
  }

  async function discard (id: string) {
    if (await confirm({ title: 'Änderung verwerfen?', text: 'Sie wird nicht gesendet und ist dann weg.', action: 'Verwerfen' })) {
      await offline.discard(id)
    }
  }
</script>
