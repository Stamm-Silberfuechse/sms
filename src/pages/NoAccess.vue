<template>
  <v-container max-width="600">
    <v-card class="mt-12 pa-4 text-center" variant="flat">
      <v-icon class="mb-2" color="primary" :icon="unlinked ? 'mdi-account-question-outline' : 'mdi-lock-outline'" size="48" />
      <v-card-title class="font-Quicksand text-wrap">{{ title }}</v-card-title>
      <v-card-text class="text-body-large">{{ text }}</v-card-text>

      <v-card-text v-if="unlinked" class="pt-0">
        <p v-if="session.email" class="mb-2">Dein Login: <strong>{{ session.email }}</strong></p>
        <p v-if="info.contact" class="text-medium-emphasis" data-test="contact">Ansprechperson: {{ info.contact }}</p>
      </v-card-text>

      <v-card-actions class="justify-center flex-wrap">
        <v-btn v-if="session.org" color="primary" :to="{ name: 'home' }" variant="flat">Zur Übersicht</v-btn>

        <v-btn
          v-else-if="unlinked"
          color="primary"
          :loading="checking"
          prepend-icon="mdi-refresh"
          variant="flat"
          @click="recheck"
        >
          Erneut prüfen
        </v-btn>

        <v-btn v-else-if="reason === 'error'" color="primary" variant="flat" @click="reload">Erneut versuchen</v-btn>
        <v-btn prepend-icon="mdi-logout" variant="text" @click="logout">Abmelden</v-btn>
      </v-card-actions>
    </v-card>

    <PrivacyLinks :imprint-url="legal.imprint_url" :privacy-url="legal.privacy_url" />
  </v-container>
</template>

<script lang="ts" setup>
  import { computed, ref } from 'vue'
  import { useRoute, useRouter } from 'vue-router'
  import PrivacyLinks from '@/components/PrivacyLinks.vue'
  import { usePublicInfo } from '@/composables/publicInfo'
  import { logout } from '@/plugins/auth'
  import { useSessionStore } from '@/stores/session'

  const session = useSessionStore()
  const route = useRoute()
  const router = useRouter()
  const reason = computed(() => route.query.reason)
  // a login that belongs to no member and has no role
  const unlinked = computed(() => !session.org && reason.value !== 'error')
  // organization, contact and the legal links, without a token (also when the login belongs to no organization)
  const info = usePublicInfo()
  const legal = computed(() => {
    const own = session.org?.settings?.privacy
    return own ? { privacy_url: own.policy_url || null, imprint_url: own.imprint_url || null } : info.value
  })
  const checking = ref(false)

  const title = computed(() => {
    if (reason.value === 'error') {
      return 'Verbindung fehlgeschlagen'
    }
    return session.org ? 'Kein Zugriff' : 'Dein Login ist noch keinem Mitglied zugeordnet'
  })
  const text = computed(() => {
    if (reason.value === 'error') {
      return 'Deine Daten konnten nicht geladen werden. Bitte versuch es gleich noch einmal.'
    }
    return session.org
      ? 'Für diese Seite fehlt dir die Berechtigung.'
      : `Sag der Stammesführung${info.value.organization ? ` (${info.value.organization})` : ''} Bescheid, mit welcher E-Mail-Adresse du dich angemeldet hast. Sobald dein Login einem Mitglied zugeordnet ist, siehst du hier alles Weitere.`
  })

  async function recheck () {
    checking.value = true
    try {
      await session.load()
    } finally {
      checking.value = false
    }
    if (session.org) {
      router.replace({ name: 'home' })
    }
  }

  function reload () {
    window.location.assign('/')
  }
</script>
