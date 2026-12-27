<template>
  <v-container max-width="1400">
    <PageTitle title="Einstellungen" />

    <MasonryGrid>
      <v-card key="theme" title="Darstellung" variant="flat">
        <v-card-text>
          <v-btn-toggle
            color="primary"
            divided
            mandatory
            :model-value="themeChoice"
            variant="outlined"
            @update:model-value="setTheme"
          >
            <v-btn prepend-icon="mdi-theme-light-dark" value="system">System</v-btn>
            <v-btn prepend-icon="mdi-white-balance-sunny" value="light">Hell</v-btn>
            <v-btn prepend-icon="mdi-weather-night" value="dark">Dunkel</v-btn>
          </v-btn-toggle>
        </v-card-text>
      </v-card>

      <v-card key="push" title="Benachrichtigungen" variant="flat">
        <v-card-text>
          <template v-if="pushSupported">
            <p class="mb-3">
              Auf diesem Gerät benachrichtigt werden, z. B. wenn eine Mail auf deine Freigabe wartet.
              Was du überhaupt bekommen möchtest, stellst du unter <router-link :to="{ name: 'account' }">Mein Konto</router-link> für alle Geräte ein.
            </p>

            <v-switch
              :disabled="pushBusy"
              :label="push.subscribed.value ? 'An' : 'Aus'"
              :loading="pushBusy"
              :model-value="push.subscribed.value"
              @update:model-value="togglePush"
            />

            <v-btn
              v-if="push.subscribed.value"
              class="mt-2"
              prepend-icon="mdi-bell-ring-outline"
              variant="tonal"
              @click="testPush"
            >
              Test senden
            </v-btn>
          </template>

          <p v-else class="text-medium-emphasis">
            Dieser Browser kann keine Benachrichtigungen empfangen. Auf iPhone und iPad: zuerst „Zum Home-Bildschirm“ hinzufügen
            und die App von dort öffnen.
          </p>
        </v-card-text>
      </v-card>

      <v-card key="tour" title="Einführung" variant="flat">
        <v-card-text>
          <p class="mb-3">
            Die kurze Tour durch die App noch einmal von vorn.
          </p>

          <v-btn
            data-test="tour-repeat"
            prepend-icon="mdi-map-marker-path"
            variant="tonal"
            @click="repeatTour"
          >Einführung wiederholen</v-btn>
        </v-card-text>
      </v-card>

      <!-- imprint and privacy notice of the organization (Verwaltung → Datenschutz), #89 -->
      <v-card
        v-if="legal.policy_url || legal.imprint_url"
        key="legal"
        data-test="legal"
        title="Rechtliches"
        variant="flat"
      >
        <v-list density="compact">
          <v-list-item
            v-if="legal.imprint_url"
            append-icon="mdi-open-in-new"
            :href="legal.imprint_url"
            prepend-icon="mdi-card-account-details-outline"
            rel="noopener"
            target="_blank"
            title="Impressum"
          />

          <v-list-item
            v-if="legal.policy_url"
            append-icon="mdi-open-in-new"
            :href="legal.policy_url"
            prepend-icon="mdi-shield-account-outline"
            rel="noopener"
            target="_blank"
            title="Datenschutzerklärung"
          />
        </v-list>
      </v-card>

      <!-- which installation and versions: for the administration -->
      <VersionCard v-if="session.can('org.admin') || session.me?.platform_admin" key="version" />
    </MasonryGrid>
  </v-container>
</template>

<script lang="ts" setup>
  import { computed, onMounted, ref } from 'vue'
  import { useRouter } from 'vue-router'
  import { useTheme } from 'vuetify'
  import MasonryGrid from '@/components/MasonryGrid.vue'
  import PageTitle from '@/components/PageTitle.vue'
  import VersionCard from '@/components/VersionCard.vue'
  import { useNotify } from '@/composables/notify'
  import { useOnboarding } from '@/composables/onboarding'
  import { pushSupported, usePush } from '@/composables/push'
  import { THEME_KEY } from '@/plugins/vuetify'
  import { useSessionStore } from '@/stores/session'
  import { api, ApiError } from '@/utils/api'

  const session = useSessionStore()
  const theme = useTheme()
  const router = useRouter()
  const onboarding = useOnboarding()
  const legal = computed(() => session.org?.settings?.privacy ?? {})

  // the tour starts on the overview
  async function repeatTour () {
    await router.push({ name: 'home' })
    await onboarding.repeat()
  }

  const themeChoice = ref(localStorage.getItem(THEME_KEY) ?? 'system')

  const notify = useNotify()
  const push = usePush()
  const pushBusy = ref(false)

  async function togglePush (on: boolean | null) {
    pushBusy.value = true
    try {
      if (on) {
        await push.subscribe()
        notify.success('Benachrichtigungen sind an')
      } else {
        await push.unsubscribe()
        notify.info('Benachrichtigungen sind aus')
      }
    } catch (error) {
      notify.error(error instanceof Error ? error.message : 'Das hat nicht geklappt.')
    } finally {
      pushBusy.value = false
    }
  }

  async function testPush () {
    try {
      const { sent } = await api<{ sent: number }>('/push/test', { method: 'POST' })
      notify.info(sent ? 'Test gesendet' : 'Kein Gerät erreicht')
    } catch (error) {
      notify.error(error instanceof ApiError ? error.message : 'Test fehlgeschlagen')
    }
  }

  function setTheme (value: string) {
    themeChoice.value = value
    localStorage.setItem(THEME_KEY, value)
    theme.change(value)
  }

  onMounted(() => push.refresh())
</script>
