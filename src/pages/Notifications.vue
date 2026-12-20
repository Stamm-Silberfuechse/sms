<template>
  <v-container max-width="800">
    <PageTitle title="Benachrichtigungen" />

    <div class="d-flex flex-wrap align-center ga-2 mb-4">
      <v-btn-toggle
        v-model="filter"
        color="primary"
        data-test="notification-filter"
        density="compact"
        mandatory
        variant="outlined"
      >
        <v-btn text="Alle" value="all" />

        <v-btn :text="`Ungelesen (${store.unread})`" value="unread" />
      </v-btn-toggle>

      <v-spacer />

      <v-btn
        data-test="notification-read-all"
        :disabled="store.unread === 0"
        prepend-icon="mdi-check-all"
        text="Alle als gelesen markieren"
        variant="text"
        @click="store.markAllRead()"
      />

      <v-btn prepend-icon="mdi-cog-outline" text="Push-Einstellungen" :to="{ name: 'account' }" variant="text" />
    </div>

    <v-card variant="flat">
      <v-list v-if="shown.length > 0" class="py-0" data-test="notification-list">
        <template v-for="(n, i) in shown" :key="n.id">
          <v-divider v-if="i > 0" />

          <NotificationItem :item="n" wrap>
            <template #actions>
              <v-btn
                aria-label="Benachrichtigung löschen"
                data-test="notification-delete"
                icon="mdi-close"
                size="small"
                variant="text"
                @click.stop="store.remove(n.id)"
              />
            </template>
          </NotificationItem>
        </template>
      </v-list>

      <v-card-text v-else-if="store.loaded" class="text-center text-medium-emphasis py-8">
        {{ filter === 'unread' ? 'Alles gelesen.' : 'Noch keine Benachrichtigungen. Hier landet alles, was dir das SMS mitteilt, auch wenn kein Push ankommt.' }}
      </v-card-text>
    </v-card>

    <div v-if="store.more" class="d-flex justify-center mt-4">
      <v-btn text="Mehr laden" variant="tonal" @click="store.loadMore()" />
    </div>
  </v-container>
</template>

<script lang="ts" setup>
  // The notification center (#273): everything sms-api told this login (feedback answers, announcements, approvals, live feed,
  // hooks, registrations), also when push is switched off or no device is registered. Kept for half a year.
  import { computed, onMounted, ref } from 'vue'
  import NotificationItem from '@/components/notifications/NotificationItem.vue'
  import PageTitle from '@/components/PageTitle.vue'
  import { useNotificationStore } from '@/stores/notifications'

  const store = useNotificationStore()
  const filter = ref<'all' | 'unread'>('all')

  const shown = computed(() => (filter.value === 'unread' ? store.items.filter(n => !n.read_at) : store.items))

  onMounted(() => {
    void store.reload()
  })
</script>
