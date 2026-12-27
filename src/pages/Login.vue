<template>
  <v-container class="fill-height d-flex flex-column align-center justify-center">
    <v-card class="pa-6 text-center" elevation="8" max-width="400" width="100%">
      <v-img
        v-if="logo"
        class="mx-auto mb-4"
        height="96"
        :src="logo"
        width="96"
      />

      <h1 class="font-Quicksand font-weight-bold text-headline-large mb-2">
        {{ config.title }}
        <v-chip
          v-if="badge"
          class="ml-2"
          :color="badge.color"
          label
          size="small"
          variant="tonal"
        >{{ badge.label }}</v-chip>
      </h1>

      <p v-if="loggedOut" class="text-medium-emphasis mb-6">Du hast dich abgemeldet.</p>
      <p v-else class="text-medium-emphasis mb-6">Melde dich mit deinem Konto an.</p>

      <v-btn
        block
        color="primary"
        :loading="busy"
        prepend-icon="mdi-login"
        size="large"
        @click="signIn"
      >
        Anmelden
      </v-btn>

      <div class="d-flex justify-space-between mt-4 text-body-medium">
        <router-link class="text-primary" :to="{ name: 'register' }">Konto erstellen</router-link>
        <router-link class="text-primary" :to="{ name: 'recover' }">Passwort vergessen?</router-link>
      </div>
    </v-card>

    <PrivacyLinks :imprint-url="legal.imprint_url" on-primary :privacy-url="legal.privacy_url" />
  </v-container>
</template>

<script lang="ts" setup>
  import { ref } from 'vue'
  import { useRoute } from 'vue-router'
  import PrivacyLinks from '@/components/PrivacyLinks.vue'
  import { usePublicInfo } from '@/composables/publicInfo'
  import { useConfig } from '@/config'
  import { justLoggedOut, login } from '@/plugins/auth'
  import { stageBadge } from '@/utils/stage'

  const legal = usePublicInfo()

  const config = useConfig()
  const badge = stageBadge(config.deployment?.stage)
  const route = useRoute()
  const busy = ref(false)
  const loggedOut = justLoggedOut()
  const logo = config.branding?.logo

  async function signIn () {
    busy.value = true
    const target = typeof route.query.redirect === 'string' ? route.query.redirect : '/'
    await login(target)
  }
</script>
