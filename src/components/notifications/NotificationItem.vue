<template>
  <v-list-item
    :class="{ unread: !item.read_at }"
    data-test="notification"
    :lines="lines"
    @click="open"
  >
    <template #prepend>
      <v-avatar :color="item.read_at ? undefined : 'primary'" size="36" variant="tonal">
        <v-icon :icon="topicIcon(item.topic)" size="20" />
      </v-avatar>
    </template>

    <v-list-item-title :class="item.read_at ? '' : 'font-weight-bold'">{{ item.title }}</v-list-item-title>

    <v-list-item-subtitle v-if="item.body" :class="{ 'text-wrap': wrap }">{{ item.body }}</v-list-item-subtitle>

    <v-list-item-subtitle class="text-caption mt-1">{{ notificationTime(item.created_at) }}</v-list-item-subtitle>

    <template #append>
      <div class="d-flex align-center">
        <v-badge
          v-if="!item.read_at"
          class="mr-2"
          color="primary"
          dot
          inline
        />

        <slot name="actions" />
      </div>
    </template>
  </v-list-item>
</template>

<script lang="ts" setup>
  // One entry of the notification center (#273), in the bell's menu and on /notifications: a click marks it as read and opens its page.
  import type { AppNotification } from '@/types/db'
  import { computed } from 'vue'
  import { useRouter } from 'vue-router'
  import { useNotificationStore } from '@/stores/notifications'
  import { notificationTime, topicIcon } from '@/utils/notifications'

  const props = withDefaults(defineProps<{ item: AppNotification, wrap?: boolean }>(), { wrap: false })
  const emit = defineEmits<{ opened: [] }>()

  const store = useNotificationStore()
  const router = useRouter()
  const lines = computed(() => (props.wrap ? 'three' : 'two'))

  async function open () {
    void store.markRead(props.item.id)
    emit('opened')
    if (props.item.url) {
      await router.push(props.item.url)
    }
  }
</script>

<style scoped>
.unread {
  background: rgba(var(--v-theme-primary), 0.05);
}
</style>
