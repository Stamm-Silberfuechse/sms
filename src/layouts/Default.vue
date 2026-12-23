<template>
  <v-app>
    <v-app-bar elevation="0">
      <v-app-bar-nav-icon v-if="mobile && session.org" @click="drawer = !drawer" />

      <router-link class="ml-4 d-flex" :to="{ name: 'home' }">
        <img alt="" height="35" :src="logo" width="35">
      </router-link>

      <router-link class="title-link font-nistra appbar-title ml-3" :to="{ name: 'home' }">
        {{ config.title }}
      </router-link>

      <v-chip
        v-if="badge"
        class="ml-2 stage-badge"
        :color="badge.color"
        data-test="stage-badge"
        label
        size="x-small"
        variant="tonal"
      >{{ badge.label }}</v-chip>

      <v-spacer />

      <!-- on a wide screen the search sits in the middle of the bar, whatever is left and right of it -->
      <div v-if="session.org && !mobile" class="search-center">
        <v-btn
          class="search-button"
          data-test="search-button"
          prepend-icon="mdi-magnify"
          variant="tonal"
          @click="searching = true"
        >
          Suchen
          <v-spacer />
          <kbd class="ml-3 key-hint">Strg K</kbd>
        </v-btn>
      </div>

      <v-menu v-if="session.organizations.length > 1">
        <template #activator="{ props }">
          <v-btn v-bind="props" append-icon="mdi-chevron-down" class="mr-2" variant="text">
            {{ session.org?.short_name }}
          </v-btn>
        </template>

        <v-list density="compact">
          <v-list-item
            v-for="o in session.organizations"
            :key="o.id"
            :active="o.id === session.org?.id"
            color="primary"
            :title="o.name"
            @click="switchOrganization(o.id)"
          />
        </v-list>
      </v-menu>

      <!-- right end of the bar; on a phone the search stays rightmost and the bell sits left of it -->
      <NotificationBell v-if="session.accountId" />

      <v-btn
        v-if="session.org && mobile"
        aria-label="Suchen"
        class="mr-1"
        data-test="search-button"
        icon="mdi-magnify"
        variant="text"
        @click="searching = true"
      />
    </v-app-bar>

    <v-navigation-drawer v-if="session.org" v-model="drawer" :expand-on-hover="!mobile" :rail="!mobile">
      <v-list density="compact" nav>
        <v-list-item
          v-for="item in mainNav"
          :key="item.title"
          :active="item.active?.(route.path)"
          color="primary"
          :data-tour="item.tour"
          :exact="item.exact"
          :prepend-icon="item.icon"
          :title="item.title"
          :to="item.to"
        />
      </v-list>

      <template #append>
        <v-divider />

        <v-list density="compact" nav>
          <!-- one entry for all admin pages; it stays highlighted on them -->
          <v-list-item
            v-if="adminPages(session).length > 0"
            :active="route.path.startsWith('/verwaltung')"
            color="primary"
            data-tour="admin"
            prepend-icon="mdi-shield-outline"
            title="Verwaltung"
            :to="{ name: 'admin' }"
          />

          <v-list-item
            color="primary"
            data-tour="account"
            prepend-icon="mdi-account-circle-outline"
            title="Mein Konto"
            :to="{ name: 'account' }"
          />

          <v-list-item color="primary" prepend-icon="mdi-cog-outline" title="Einstellungen" :to="{ name: 'settings' }" />
        </v-list>

        <v-divider />

        <v-list-item class="py-2 user-item" lines="two">
          <template #prepend>
            <!-- a login that is one member shows that member's picture; household logins keep the initials (#60) -->
            <PersonAvatar
              v-if="session.selfPerson"
              data-test="account-avatar"
              :first-name="session.selfPerson.first_name"
              :last-name="session.selfPerson.last_name"
              :photo-path="session.selfPerson.photo_path"
            />

            <v-avatar
              v-else
              color="primary"
              data-test="account-avatar"
              size="36"
              variant="tonal"
            >
              <span class="text-body-medium font-weight-medium">{{ initials }}</span>
            </v-avatar>
          </template>

          <v-list-item-title>{{ session.name || session.email }}</v-list-item-title>
          <v-list-item-subtitle>{{ session.email }}</v-list-item-subtitle>

          <template #append>
            <ViewAsMenu />

            <v-tooltip location="top" text="Abmelden">
              <template #activator="{ props }">
                <v-btn
                  aria-label="Abmelden"
                  v-bind="props"
                  color="primary"
                  data-no-tooltip
                  icon="mdi-logout"
                  variant="text"
                  @click="signOut"
                />
              </template>
            </v-tooltip>
          </template>
        </v-list-item>
      </template>
    </v-navigation-drawer>

    <CommandPalette v-if="session.org" v-model="searching" />
    <AnnouncementDialog v-if="session.org && session.can('announcements.write')" v-model="announcementOpen" :initial="announcementPrefill" />
    <ShortcutsDialog v-if="session.org" v-model="showHelp" />

    <template v-if="session.org">
      <FeedbackFab />
      <FeedbackDialog v-model="feedbackOpen" />
    </template>

    <TourOverlay v-if="session.org && ready" v-model:drawer="drawer" :temporary="mobile" />

    <v-main>
      <ViewAsBanner />

      <!-- changes from a Fahrtenmappe not sent yet (#285) -->
      <OfflineOutboxBanner />

      <!-- the server stopped answering while the app was open (#283) -->
      <v-alert
        v-if="!online"
        class="ma-4 mb-0"
        data-test="offline-banner"
        density="compact"
        icon="mdi-wifi-off"
        type="warning"
        variant="tonal"
      >
        <div class="d-flex flex-wrap align-center ga-2">
          <span class="flex-grow-1">Offline: keine Verbindung zum Server. Laden und Speichern geht erst wieder mit Verbindung.</span>

          <v-btn size="small" :to="{ name: 'offline', query: { from: route.fullPath } }" variant="text">Offline-Ansicht</v-btn>
        </div>
      </v-alert>

      <router-view v-if="ready" :key="viewKey" />

      <div v-else class="d-flex justify-center pt-16">
        <v-progress-linear
          color="primary"
          height="6"
          indeterminate
          rounded
          style="max-width: 200px;"
        />
      </div>
    </v-main>
  </v-app>
</template>

<script lang="ts" setup>
  import { computed, ref, watch } from 'vue'
  import { useRoute, useRouter } from 'vue-router'
  import { useDisplay, useTheme } from 'vuetify'
  import AnnouncementDialog from '@/components/announcements/AnnouncementDialog.vue'
  import CommandPalette from '@/components/CommandPalette.vue'
  import FeedbackDialog from '@/components/feedback/FeedbackDialog.vue'
  import FeedbackFab from '@/components/feedback/FeedbackFab.vue'
  import PersonAvatar from '@/components/members/PersonAvatar.vue'
  import NotificationBell from '@/components/notifications/NotificationBell.vue'
  import OfflineOutboxBanner from '@/components/offline/OfflineOutboxBanner.vue'
  import TourOverlay from '@/components/onboarding/TourOverlay.vue'
  import ShortcutsDialog from '@/components/ShortcutsDialog.vue'
  import ViewAsBanner from '@/components/ViewAsBanner.vue'
  import ViewAsMenu from '@/components/ViewAsMenu.vue'
  import { announcementOpen, announcementPrefill } from '@/composables/announcement'
  import { confirm } from '@/composables/confirm'
  import { online } from '@/composables/connection'
  import { feedbackOpen } from '@/composables/feedback'
  import { useOnboarding } from '@/composables/onboarding'
  import { useShortcuts } from '@/composables/shortcuts'
  import { useConfig } from '@/config'
  import { logout } from '@/plugins/auth'
  import { applyBranding } from '@/plugins/vuetify'
  import { useNotificationStore } from '@/stores/notifications'
  import { useOfflineStore } from '@/stores/offline'
  import { useOrganizationStore } from '@/stores/organization'
  import { useSessionStore } from '@/stores/session'
  import { applyPalette } from '@/utils/colors'
  import { adminPages, mainPages } from '@/utils/navigation'
  import { stageBadge } from '@/utils/stage'

  const config = useConfig()
  const badge = stageBadge(config.deployment?.stage)
  const session = useSessionStore()
  const organization = useOrganizationStore()
  const notifications = useNotificationStore()
  const offline = useOfflineStore()
  const onboarding = useOnboarding()
  const theme = useTheme()
  const route = useRoute()
  const router = useRouter()
  const { mdAndDown } = useDisplay()

  const mobile = computed(() => mdAndDown.value)
  const drawer = ref(!mobile.value)
  const ready = ref(false)

  const logo = computed(() => session.org?.settings.branding?.logo
    ?? (theme.global.current.value.dark ? '/logo_rot_light.svg' : '/logo_rot.svg'))

  const initials = computed(() => (session.name || session.email)
    .split(/[\s@.]+/)
    .filter(Boolean)
    .slice(0, 2)
    .map(s => s[0]!.toUpperCase())
    .join(''))

  // another organization or another record of the same page (member to member, e.g. from the search) loads the page afresh
  const viewKey = computed(() => `${session.org?.id}:${String(route.name)}:${JSON.stringify(route.params)}`)

  const mainNav = computed(() => mainPages(session))

  // search dialog and shortcuts
  const searching = ref(false)
  const showHelp = ref(false)
  function allowed () {
    return new Set<string>([
      ...mainNav.value.map(p => p.to.name),
      ...(adminPages(session).length > 0 ? ['admin'] : []),
      'groups', 'org-chart', 'org-chart-view', 'account', 'settings',
    ])
  }
  useShortcuts({
    router,
    plainKeysOff: () => route.name === 'gallery-tag',
    allowed,
    search: () => {
      if (session.org) {
        searching.value = true
      }
    },
    help: () => {
      showHelp.value = true
    },
  })

  // shared data follow the selected organization (only a different organization reloads the page)
  watch(() => session.org?.id, async id => {
    if (!id) {
      ready.value = true
      return
    }
    ready.value = false
    try {
      await organization.load(id)
    } finally {
      ready.value = true
    }
    // the introduction is offered once per login
    await onboarding.load()
  }, { immediate: true })

  // look and title follow the organization's settings, also after they were edited
  watch(() => session.org?.settings, settings => {
    applyBranding(theme, settings?.branding)
    document.title = settings?.app_title ?? config.title
  }, { immediate: true })

  // the organization's palette becomes theme colors (light and dark)
  watch(() => organization.colors, colors => applyPalette(theme, colors), { immediate: true, deep: true })

  // the notification center follows the signed-in login (live through Realtime)
  watch(() => session.accountId, id => notifications.start(id), { immediate: true })

  // Fahrtenmappen on this device (#284): the server says which still count; the others are deleted
  watch(() => session.accountId, async id => {
    if (id) {
      await offline.load(id)
      await offline.sync()
    }
  }, { immediate: true })

  // a click on a push opens its page with ?n=<notification>: mark it as read and drop the parameter
  watch(() => route.query.n, async n => {
    if (typeof n !== 'string' || n === '') {
      return
    }
    await notifications.markRead(n)
    const { n: _, ...query } = route.query
    await router.replace({ query, hash: route.hash })
  }, { immediate: true })

  watch(mobile, m => {
    drawer.value = !m
  })

  // logging out deletes everything offline (#284): changes not sent yet would be lost (#285)
  async function signOut () {
    const waiting = offline.outbox.length
    if (waiting > 0 && !(await confirm({
      title: 'Abmelden und Änderungen verwerfen?',
      text: `${waiting === 1 ? '1 Änderung' : `${waiting} Änderungen`} aus der Fahrtenmappe ${waiting === 1 ? 'ist' : 'sind'} noch nicht gesendet und gehen beim Abmelden verloren. Entsperre die Fahrtenmappe mit Verbindung, dann wird gesendet.`,
      action: 'Trotzdem abmelden',
    }))) {
      return
    }
    await logout()
  }

  function switchOrganization (id: string) {
    session.selectOrganization(id)
  }
</script>

<style>
/* 1.6 times the width of the bare button (157 px) */
.search-button {
  width: 252px;
}

.search-center {
  position: absolute;
  inset: 0 auto 0 50%;
  display: flex;
  align-items: center;
  transform: translateX(-50%);
}

/* Borel's line box is twice its size with the baseline in the middle, so capitals sit 0.37em
   above the centre of the bar; moved down by that (measured in the browser: 11px at 30px) */
.appbar-title {
  font-size: 30px;
  line-height: 1;
  transform: translateY(0.37em);
}

.title-link,
.title-link:visited {
  text-decoration: none;
  color: rgb(var(--v-theme-on-surface));
}

/* the avatar (36 px) on the line of the nav icons: their centre is 28 px from the edge, the middle of the collapsed bar (#51) */
.v-navigation-drawer .user-item.v-list-item {
  padding-inline-start: 10px;
}

.key-hint {
  font-family: inherit;
  font-size: 0.7rem;
  padding: 0 5px;
  border: 1px solid rgba(var(--v-border-color), var(--v-border-opacity));
  border-radius: 4px;
}
</style>
