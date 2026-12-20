<template>
  <v-container class="fill-height d-flex align-center justify-center">
    <v-card
      v-if="failed"
      class="pa-6 text-center"
      elevation="8"
      max-width="400"
      width="100%"
    >
      <h1 class="font-Quicksand font-weight-bold text-headline-small mb-2">Anmeldung fehlgeschlagen</h1>
      <p class="text-medium-emphasis mb-6">Das hat nicht geklappt. Bitte versuch es noch einmal.</p>
      <v-btn block color="primary" prepend-icon="mdi-login" @click="retry">Erneut anmelden</v-btn>
    </v-card>

    <v-progress-linear
      v-else
      color="white"
      height="6"
      indeterminate
      rounded
      style="max-width: 200px;"
    />
  </v-container>
</template>

<script lang="ts" setup>
  import { onMounted, ref } from 'vue'
  import { useRouter } from 'vue-router'
  import { completeLogin, login } from '@/plugins/auth'
  import { SIGN_IN_KEY } from '@/stores/session'

  const router = useRouter()
  const failed = ref(false)

  onMounted(async () => {
    try {
      const target = await completeLogin()
      try {
        sessionStorage.setItem(SIGN_IN_KEY, '1')
      } catch {
        // no storage: the sign-in just isn't logged
      }
      await router.replace(target)
    } catch (error) {
      console.error(error)
      failed.value = true
    }
  })

  function retry () {
    login('/')
  }
</script>
