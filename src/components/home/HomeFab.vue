<template>
  <template v-if="entries.length > 0">
    <v-menu v-if="!smAndDown" location="top end" offset="8">
      <template #activator="{ props: activator }">
        <v-fab
          v-bind="activator"
          aria-label="Startseite verwalten"
          class="home-fab"
          color="primary"
          data-test="home-fab"
          icon="mdi-plus"
        />
      </template>

      <v-list data-test="home-fab-menu" density="comfortable">
        <v-list-item
          v-for="e in entries"
          :key="e.title"
          :data-test="e.test"
          :prepend-icon="e.icon"
          :title="e.title"
          @click="e.run()"
        />
      </v-list>
    </v-menu>

    <template v-else>
      <v-fab
        aria-label="Startseite verwalten"
        class="home-fab"
        color="primary"
        data-test="home-fab"
        icon="mdi-plus"
        @click="sheet = true"
      />

      <v-bottom-sheet v-model="sheet">
        <v-card data-test="home-fab-menu">
          <v-list>
            <v-list-item
              v-for="e in entries"
              :key="e.title"
              :data-test="e.test"
              :prepend-icon="e.icon"
              :title="e.title"
              @click="sheet = false; e.run()"
            />
          </v-list>
        </v-card>
      </v-bottom-sheet>
    </template>
  </template>
</template>

<script lang="ts" setup>
  // The Fab button of the start page (#215, #216): what a login with rights can add or maintain here. Each entry only if the login may;
  // without any right there is no button. A menu on a computer, a bottom sheet on a phone.
  import { computed, ref } from 'vue'
  import { useRouter } from 'vue-router'
  import { useDisplay } from 'vuetify'
  import { announcementOpen, announcementPrefill } from '@/composables/announcement'
  import { useSessionStore } from '@/stores/session'

  const session = useSessionStore()
  const router = useRouter()
  const { smAndDown } = useDisplay()
  const sheet = ref(false)

  const entries = computed(() => [
    session.can('announcements.write') && {
      title: 'Neue Ankündigung',
      icon: 'mdi-bullhorn-outline',
      test: 'fab-announcement-new',
      run: () => {
        announcementPrefill.value = null
        announcementOpen.value = true
      },
    },
    session.can('announcements.write') && {
      title: 'Ankündigungen verwalten',
      icon: 'mdi-bullhorn-variant-outline',
      test: 'fab-announcements',
      run: () => router.push({ name: 'admin-announcements' }),
    },
    session.can('org.admin') && {
      title: 'Links verwalten',
      icon: 'mdi-link-variant',
      test: 'fab-links',
      run: () => router.push({ name: 'admin-links' }),
    },
  ].filter(e => e !== false))
</script>

<style scoped>
/* fixed bottom right, above the cards (and above the phone's system bar) */
.home-fab {
  bottom: calc(72px + env(safe-area-inset-bottom));
  position: fixed;
  right: 24px;
  z-index: 1000;
}
</style>
