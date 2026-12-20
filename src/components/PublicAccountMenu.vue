<template>
  <div v-if="ready" class="d-flex align-center">
    <v-menu v-if="signedIn" location="bottom end">
      <template #activator="{ props: activator }">
        <v-btn
          v-bind="activator"
          aria-label="Konto"
          class="mr-2"
          data-test="account-menu"
          icon
          :title="name"
          variant="text"
        >
          <PersonAvatar
            v-if="self"
            :first-name="self.first_name"
            :last-name="self.last_name"
            :photo-path="self.photo_path"
            :size="36"
          />

          <v-avatar v-else color="surface" size="36"><span class="text-body-medium font-weight-medium text-primary">{{ initials }}</span></v-avatar>
        </v-btn>
      </template>

      <v-list density="compact" min-width="240">
        <v-list-item :subtitle="email" :title="name" />

        <v-divider />

        <v-list-item href="/" prepend-icon="mdi-view-dashboard-outline" title="Zum SMS" />
        <v-list-item prepend-icon="mdi-logout" title="Abmelden" @click="logout()" />
      </v-list>
    </v-menu>

    <v-btn
      v-else
      class="mr-2"
      data-test="sign-in"
      prepend-icon="mdi-login"
      variant="text"
      @click="signIn"
    >Mit Konto anmelden</v-btn>
  </div>
</template>

<script lang="ts" setup>
  // Public pages (event registration, galleries): who is signed in, with a menu to the app and to sign out; otherwise a button
  // that signs in and comes back to this page. Shown in the app bar (it takes the bar's text color).
  import type { MePerson } from '@/types/db'
  import { computed, onMounted, ref } from 'vue'
  import PersonAvatar from '@/components/members/PersonAvatar.vue'
  import { currentUser, login, logout } from '@/plugins/auth'
  import { useSessionStore } from '@/stores/session'

  const session = useSessionStore()
  const ready = ref(false)
  const signedIn = ref(false)
  const self = computed<MePerson | null>(() => session.selfPerson)
  const name = computed(() => session.name || session.email)
  const email = computed(() => session.email)
  const initials = computed(() => name.value.split(/[\s@.]+/).filter(Boolean).slice(0, 2).map(s => s[0]!.toUpperCase()).join(''))

  const signIn = () => login(location.pathname + location.search)

  onMounted(async () => {
    try {
      signedIn.value = !!(await currentUser())
      if (signedIn.value && !session.me) {
        await session.load()
      }
    } catch {
      signedIn.value = false
    } finally {
      ready.value = true
    }
  })
</script>
