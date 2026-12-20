<template>
  <v-menu v-model="open" :close-on-content-click="false" location="bottom end" offset="4">
    <template #activator="{ props: activator }">
      <v-btn
        v-bind="activator"
        :aria-label="label"
        class="mr-1"
        data-test="notification-bell"
        icon
        variant="text"
      >
        <v-badge v-if="store.unread > 0" color="error" :content="badgeText(store.unread)" data-test="notification-count">
          <v-icon icon="mdi-bell-outline" />
        </v-badge>

        <v-icon v-else icon="mdi-bell-outline" />
      </v-btn>
    </template>

    <v-card data-test="notification-menu" min-width="320" width="380">
      <v-card-item title="Benachrichtigungen">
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
  // The bell in the app bar (#273): unread count, the last three notifications, and the way to the notification center.
  import { computed, ref } from 'vue'
  import NotificationItem from '@/components/notifications/NotificationItem.vue'
  import { useNotificationStore } from '@/stores/notifications'
  import { badgeText } from '@/utils/notifications'

  const store = useNotificationStore()
  const open = ref(false)

  const label = computed(() => (store.unread > 0 ? `Benachrichtigungen, ${store.unread} ungelesen` : 'Benachrichtigungen'))
</script>
