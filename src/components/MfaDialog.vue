<template>
  <FormDialog v-model="mfaPrompt" readonly title="Zweiter Faktor nötig">
    <p class="mb-3">
      Gesundheits- und Bankdaten anderer siehst du nur, wenn du dich mit einem zweiten Faktor angemeldet hast (zum Beispiel einer
      Authenticator-App). Deine eigenen Daten und die deiner Familie bleiben auch ohne ihn sichtbar.
    </p>

    <p class="text-medium-emphasis text-body-medium">
      Noch keinen zweiten Faktor? Richte ihn unter Mein Konto ein. Danach, oder wenn du schon einen hast: neu anmelden.
    </p>

    <template #actions-start>
      <v-btn
        data-test="mfa-setup"
        prepend-icon="mdi-shield-key-outline"
        variant="text"
        @click="setUp"
      >
        Zweiten Faktor einrichten
      </v-btn>

      <v-btn
        color="primary"
        data-test="mfa-login"
        prepend-icon="mdi-login"
        variant="flat"
        @click="signInAgain"
      >Neu anmelden</v-btn>
    </template>
  </FormDialog>
</template>

<script lang="ts" setup>
  // Shown when sms-api refuses health or bank data of others for lack of a second factor (#117, composables/mfa.ts).
  import { useRoute, useRouter } from 'vue-router'
  import FormDialog from '@/components/FormDialog.vue'
  import { mfaPrompt } from '@/composables/mfa'
  import { loginAgain } from '@/plugins/auth'

  const route = useRoute()
  const router = useRouter()

  function setUp () {
    mfaPrompt.value = false
    router.push({ name: 'account', query: { 'zweiter-faktor': null } })
  }

  async function signInAgain () {
    mfaPrompt.value = false
    await loginAgain(route.fullPath)
  }
</script>
