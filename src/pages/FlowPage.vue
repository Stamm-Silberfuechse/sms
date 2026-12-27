<template>
  <v-container class="fill-height d-flex flex-column align-center justify-center">
    <v-card class="pa-6" elevation="8" max-width="440" width="100%">
      <v-img
        v-if="logo"
        class="mx-auto mb-4"
        height="72"
        :src="logo"
        width="72"
      />

      <h1 class="font-Quicksand font-weight-bold text-headline-small text-center mb-1">{{ heading }}</h1>
      <p v-if="lead" class="text-medium-emphasis text-center mb-4">{{ lead }}</p>

      <v-progress-linear v-if="loading" class="mb-4" indeterminate />

      <v-alert
        v-if="error"
        class="mb-4"
        density="comfortable"
        type="error"
        variant="tonal"
      >{{ error }}</v-alert>

      <template v-if="state?.challenge">
        <div v-if="state.challenge.component === 'done'">
          <v-alert class="mb-4" density="comfortable" type="success" variant="tonal">{{ doneText }}</v-alert>
          <v-btn block color="primary" @click="login('/')">Anmelden</v-btn>
        </div>

        <FlowRunner
          v-else
          :busy="busy"
          :challenge="state.challenge"
          :submit-text="submitText"
          @answer="answer"
        />
      </template>

      <div v-if="!loading && !state && error" class="mt-2">
        <v-btn block variant="tonal" @click="restart">Noch einmal versuchen</v-btn>
      </div>

      <template v-if="google && props.flow === 'registration' && state?.challenge?.component !== 'done'">
        <div class="d-flex align-center ga-3 my-4 text-medium-emphasis">
          <v-divider />oder<v-divider />
        </div>

        <v-btn
          block
          data-test="google-register"
          :href="google"
          prepend-icon="mdi-google"
          variant="outlined"
        >Mit Google registrieren</v-btn>
      </template>

      <div class="text-center mt-4">
        <router-link class="text-primary" :to="{ name: 'login' }">Zurück zur Anmeldung</router-link>
      </div>
    </v-card>

    <PrivacyLinks :imprint-url="legal.imprint_url" on-primary :privacy-url="legal.privacy_url" />
  </v-container>
</template>

<script lang="ts" setup>
  // Registration, password reset and invitation without leaving the app (#97): Authentik's flows, drawn by FlowRunner.
  import type { FlowState, PublicFlow } from '@/utils/flows'
  import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
  import { useRoute } from 'vue-router'
  import FlowRunner from '@/components/flow/FlowRunner.vue'
  import PrivacyLinks from '@/components/PrivacyLinks.vue'
  import { usePublicInfo } from '@/composables/publicInfo'
  import { googleUrl, useConfig } from '@/config'
  import { login } from '@/plugins/auth'
  import { ApiError } from '@/utils/api'
  import { publicFlows } from '@/utils/flows'

  const legal = usePublicInfo()

  const props = defineProps<{ flow: PublicFlow }>()
  const route = useRoute()
  const config = useConfig()
  const logo = config.branding?.logo
  // a new login with a Google account (#42): Authentik creates it, waiting for approval like this form's
  const google = googleUrl(config)
  const state = ref<FlowState | null>(null)
  const loading = ref(false)
  const busy = ref(false)
  const error = ref('')

  const TEXTS: Record<PublicFlow, { heading: string, lead: string, submit: string, done: string }> = {
    registration: {
      heading: 'Konto erstellen',
      lead: 'Du bekommst eine E-Mail zur Bestätigung. Danach schaltet die Verwaltung dein Konto frei.',
      submit: 'Konto erstellen',
      done: 'Dein Konto ist angelegt.',
    },
    recovery: {
      heading: 'Passwort vergessen?',
      lead: 'Wir schicken dir einen Link, mit dem du ein neues Passwort setzt.',
      submit: 'Weiter',
      done: 'Dein neues Passwort ist gesetzt. Melde dich jetzt an.',
    },
    invitation: {
      heading: 'Willkommen',
      lead: 'Lege dein Passwort fest, um dein Konto anzulegen.',
      submit: 'Konto anlegen',
      done: 'Dein Konto ist angelegt. Melde dich jetzt mit deiner E-Mail-Adresse und deinem Passwort an.',
    },
  }
  const heading = computed(() => state.value?.challenge?.title || TEXTS[props.flow].heading)
  const lead = computed(() => state.value?.challenge?.component === 'done' ? '' : TEXTS[props.flow].lead)
  const submitText = computed(() => TEXTS[props.flow].submit)
  const doneText = computed(() => TEXTS[props.flow].done)

  function fail (e: unknown) {
    error.value = e instanceof ApiError ? e.message : 'Das hat nicht geklappt. Bitte versuch es noch einmal.'
  }

  async function restart () {
    error.value = ''
    loading.value = true
    try {
      state.value = await publicFlows.open(props.flow, typeof route.params.token === 'string' ? route.params.token : undefined)
    } catch (error_) {
      state.value = null
      fail(error_)
    } finally {
      loading.value = false
    }
  }

  async function answer (body: Record<string, unknown>) {
    error.value = ''
    busy.value = true
    try {
      state.value = await publicFlows.step(state.value!.id, body)
    } catch (error_) {
      fail(error_)
    } finally {
      busy.value = false
    }
  }

  onMounted(restart)
  onBeforeUnmount(() => {
    if (state.value) {
      publicFlows.close(state.value.id)
    }
  })
</script>
