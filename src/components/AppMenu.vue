<template>
  <v-menu v-model="open" :close-on-content-click="false" location="bottom end" offset="4">
    <template #activator="{ props: activator }">
      <v-btn
        v-bind="activator"
        :aria-label="label"
        class="mr-1"
        data-test="app-menu"
        icon
        variant="text"
      >
        <v-badge v-if="store.unread > 0" color="error" :content="badgeText(store.unread)" data-test="notification-count">
          <v-icon icon="mdi-dots-vertical" />
        </v-badge>

        <v-icon v-else icon="mdi-dots-vertical" />
      </v-btn>
    </template>

    <v-list v-if="view === 'menu'" data-test="app-menu-list" density="comfortable" min-width="240">
      <v-list-item data-test="menu-notifications" prepend-icon="mdi-bell-outline" title="Benachrichtigungen" @click="view = 'notifications'">
        <template v-if="store.unread > 0" #append>
          <v-badge color="error" :content="badgeText(store.unread)" inline />
        </template>
      </v-list-item>

      <v-list-item
        v-if="feedback"
        data-test="menu-feedback"
        prepend-icon="mdi-message-alert-outline"
        title="Feedback"
        @click="openFeedback"
      />
    </v-list>

    <v-card v-else data-test="notification-menu" min-width="320" width="380">
      <v-card-item title="Benachrichtigungen">
        <template #prepend>
          <v-btn
            aria-label="Zurück"
            density="comfortable"
            icon="mdi-arrow-left"
            variant="text"
            @click="view = 'menu'"
          />
        </template>

        <template #append>
          <v-btn
            v-if="store.unread > 0"
            size="small"
            text="Alle gelesen"
            variant="text"
            @click="store.markAllRead()"
          />
        </template>
      </v-card-item>

      <v-list v-if="store.latest.length > 0" class="py-0">
        <NotificationItem
          v-for="n in store.latest"
          :key="n.id"
          :item="n"
          @opened="open = false"
        />
      </v-list>

      <v-card-text v-else class="text-medium-emphasis">Noch keine Benachrichtigungen.</v-card-text>

      <v-divider />

      <v-card-actions>
        <v-btn
          block
          color="primary"
          data-test="notification-all"
          text="Alle ansehen"
          :to="{ name: 'notifications' }"
          variant="text"
          @click="open = false"
        />
      </v-card-actions>
    </v-card>
  </v-menu>
</template>

<script lang="ts" setup>
  // The menu at the right end of the app bar (#106, before: the bell of #273): Benachrichtigungen (the last three and the way to the
  // notification center, in the same menu) and Feedback (the dialog of #268, formerly a floating button). The unread count sits on the button.
  import { computed, ref, watch } from 'vue'
  import NotificationItem from '@/components/notifications/NotificationItem.vue'
  import { feedbackOpen } from '@/composables/feedback'
  import { useNotificationStore } from '@/stores/notifications'
  import { badgeText } from '@/utils/notifications'

  /** whether "Feedback" is offered (only with an organization: tickets belong to one) */
  defineProps<{ feedback?: boolean }>()

  const store = useNotificationStore()
  const open = ref(false)
  const view = ref<'menu' | 'notifications'>('menu')

  // a closed menu opens with its two entries again
  watch(open, isOpen => {
    if (!isOpen) {
      view.value = 'menu'
    }
  })

  const label = computed(() => (store.unread > 0 ? `Menü, ${store.unread} ungelesene Benachrichtigungen` : 'Menü'))

  function openFeedback () {
    open.value = false
    feedbackOpen.value = true
  }
</script>
