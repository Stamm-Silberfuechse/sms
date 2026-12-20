<template>
  <v-card v-if="visible" data-test="live-card" variant="flat">
    <v-card-item>
      <template #prepend>
        <v-icon color="error" icon="mdi-broadcast" />
      </template>

      <v-card-title>Live</v-card-title>
      <v-card-subtitle>{{ total }} {{ total === 1 ? 'Beitrag' : 'Beiträge' }}</v-card-subtitle>
    </v-card-item>

    <v-card-text v-if="posts.length === 0" class="text-medium-emphasis pt-0">Noch keine Beiträge.</v-card-text>

    <div v-else class="d-flex flex-column ga-3 px-4 pb-2">
      <PostCard
        v-for="p in posts"
        :key="p.id"
        :can-write="false"
        compact
        :liked="false"
        :photos="photosOf(p.id)"
        :post="p"
        :urls="urls"
        @like="$router.push({ name: 'event-feed', params: { id: event.id } })"
        @need="more"
      />
    </div>

    <v-card-actions>
      <v-spacer />

      <v-btn
        v-if="canWrite"
        prepend-icon="mdi-pencil-outline"
        :to="{ name: 'event-feed', params: { id: event.id } }"
        variant="text"
      >
        Beitrag schreiben
      </v-btn>

      <v-btn
        append-icon="mdi-arrow-right"
        color="primary"
        :to="{ name: 'event-feed', params: { id: event.id } }"
        variant="tonal"
      >
        Zum Feed
      </v-btn>
    </v-card-actions>
  </v-card>
</template>

<script lang="ts" setup>
  // The newest posts of an event's live feed on the event page. Only shown to those who may read the feed.
  import type { Event, EventPost, GalleryPhoto } from '@/types/db'
  import { computed, onMounted, ref } from 'vue'
  import PostCard from '@/components/feed/PostCard.vue'
  import { supabase } from '@/plugins/supabase'
  import { useSessionStore } from '@/stores/session'
  import { signedUrls } from '@/utils/storage'

  const props = defineProps<{ event: Pick<Event, 'id' | 'feed_enabled'> }>()
  const session = useSessionStore()
  const visible = ref(false)
  const posts = ref<EventPost[]>([])
  const photos = ref<GalleryPhoto[]>([])
  const urls = ref<Record<string, string>>({})
  const total = ref(0)
  const canWrite = computed(() => session.can('feed.write'))
  const photosOf = (id: string) => photos.value.filter(p => (p as GalleryPhoto & { post_id?: string }).post_id === id)

  async function more (paths: string[]) {
    urls.value = { ...urls.value, ...await signedUrls('gallery', paths) }
  }

  onMounted(async () => {
    if (!props.event.feed_enabled) {
      return
    }
    const feeds = await supabase.rpc('my_feeds')
    if (!((feeds.data ?? []) as Array<{ event_id: string }>).some(f => f.event_id === props.event.id)) {
      return
    }
    visible.value = true
    const res = await supabase.from('event_posts').select('*', { count: 'exact' }).eq('event_id', props.event.id).order('pinned', { ascending: false }).order('created_at', { ascending: false }).limit(2)
    posts.value = (res.data ?? []) as EventPost[]
    total.value = res.count ?? posts.value.length
    if (posts.value.length > 0) {
      const ph = await supabase.from('gallery_photos').select('*').in('post_id', posts.value.map(p => p.id)).neq('review', 'blocked').order('taken_at')
      photos.value = (ph.data ?? []) as GalleryPhoto[]
      urls.value = await signedUrls('gallery', photos.value.map(p => p.thumbnail_path))
    }
  })
</script>
