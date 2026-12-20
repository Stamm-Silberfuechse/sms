<template>
  <v-app>
    <OfflineBar />

    <v-main>
      <OfflineOutboxBanner />

      <v-container max-width="720">
        <v-card v-if="!online" class="mt-4 pa-2" data-test="offline-page" variant="flat">
          <v-card-item>
            <template #prepend><v-icon color="warning" icon="mdi-wifi-off" size="40" /></template>

            <v-card-title class="font-Quicksand text-wrap">Keine Verbindung zum Server</v-card-title>
            <v-card-subtitle class="text-wrap">Ohne Internet lassen sich keine Daten laden oder speichern.</v-card-subtitle>
          </v-card-item>

          <v-card-text>Sobald das Gerät wieder online ist, geht es von selbst weiter, dort wo du warst.</v-card-text>

          <v-card-actions>
            <v-btn
              color="primary"
              data-test="offline-retry"
              :loading="checking"
              prepend-icon="mdi-refresh"
              variant="flat"
              @click="retry"
            >Erneut versuchen</v-btn>
          </v-card-actions>
        </v-card>

        <v-card v-else class="mt-4 pa-2" data-test="offline-page" variant="flat">
          <v-card-item prepend-icon="mdi-wifi" title="Verbunden">
            <v-card-subtitle class="text-wrap">Das SMS ist erreichbar. Hier ist, was auch ohne Internet geht.</v-card-subtitle>
          </v-card-item>

          <v-card-actions>
            <v-btn color="primary" prepend-icon="mdi-home-outline" :to="returnPath(route.query.from)" variant="flat">Zum SMS</v-btn>
          </v-card-actions>
        </v-card>

        <OfflineBundleList class="mt-4" />

        <v-alert
          v-if="!installed"
          class="mt-4"
          data-test="offline-install"
          density="comfortable"
          icon="mdi-cellphone-arrow-down"
          title="Tipp: als App installieren"
          type="info"
          variant="tonal"
        >
          Offline startet das SMS am zuverlässigsten als App auf dem Startbildschirm (im Browsermenü „Zum Startbildschirm
          hinzufügen“ bzw. „App installieren“). Auf iPhone und iPad hält nur die installierte App Daten für unterwegs dauerhaft.
        </v-alert>
      </v-container>
    </v-main>
  </v-app>
</template>

<script lang="ts" setup>
  // Without a connection to the server (#283): the app still starts and says so; it goes back to where the user was as soon as
  // the server answers. The Fahrtenmappen on this device (#284) open here, also online. Nothing here comes from the server.
  import { ref, watch } from 'vue'
  import { useRoute, useRouter } from 'vue-router'
  import OfflineBar from '@/components/offline/OfflineBar.vue'
  import OfflineBundleList from '@/components/offline/OfflineBundleList.vue'
  import OfflineOutboxBanner from '@/components/offline/OfflineOutboxBanner.vue'
  import { checkConnection, online } from '@/composables/connection'
  import { returnPath } from '@/utils/offline'

  const route = useRoute()
  const router = useRouter()
  const checking = ref(false)

  const installed = typeof window !== 'undefined'
    && (window.matchMedia?.('(display-mode: standalone)').matches || (navigator as Navigator & { standalone?: boolean }).standalone === true)

  function back () {
    void router.replace(returnPath(route.query.from))
  }

  async function retry () {
    checking.value = true
    try {
      if (await checkConnection()) {
        back()
      }
    } finally {
      checking.value = false
    }
  }

  // the server is back (browser event, or the check every 20 s): back to where the app was sent from
  watch(online, value => {
    if (value && route.query.from) {
      back()
    }
  })

  void checkConnection()
</script>
