<template>
  <v-container max-width="1400">
    <PageTitle :back="{ name: 'event', params: { id } }" :title="event ? `Live: ${event.title}` : 'Live'">
      <v-btn
        v-if="event"
        :aria-label="subscribed ? 'Benachrichtigungen ausschalten' : 'Benachrichtigungen einschalten'"
        :icon="subscribed ? 'mdi-bell-ring-outline' : 'mdi-bell-off-outline'"
        :loading="togglingBell"
        title="Benachrichtigungen für diese Fahrt"
        variant="text"
        @click="toggleBell"
      />
    </PageTitle>

    <v-progress-linear v-if="loading" class="mb-4" color="primary" indeterminate />

    <!-- the page has the common width, the posts a reading column -->
    <div v-else-if="event" class="reading-column">
      <PostComposer
        v-if="canWrite"
        class="mb-4"
        :event="event"
        @posted="reload"
      />

      <v-btn
        v-if="newCount > 0"
        class="mb-3"
        color="primary"
        prepend-icon="mdi-arrow-up"
        variant="flat"
        @click="reload"
      >
        {{ newCount }} {{ newCount === 1 ? 'neuer Beitrag' : 'neue Beiträge' }}
      </v-btn>

      <v-card v-if="posts.length === 0" class="pa-8 text-center text-medium-emphasis" variant="flat">
        Noch keine Beiträge.
      </v-card>

      <div class="d-flex flex-column ga-4">
        <PostCard
          v-for="p in posts"
          :key="p.id"
          :can-write="canWrite"
          :liked="liked.has(p.id)"
          :photos="photosOf(p.id)"
          :post="p"
          :urls="urls"
          @edit="startEdit(p)"
          @like="toggleLike(p)"
          @need="more"
          @pin="togglePin(p)"
          @remove="remove(p)"
        />
      </div>

      <div v-if="hasMore" class="d-flex justify-center mt-4">
        <v-btn :loading="loadingMore" variant="tonal" @click="loadMore">Ältere laden</v-btn>
      </div>
    </div>

    <FormDialog
      v-model="editing"
      :on-submit="saveEdit"
      title="Beitrag bearbeiten"
    >
      <v-textarea
        v-model="editText"
        auto-grow
        counter="2000"
        label="Text"
        rows="3"
      />
    </FormDialog>
  </v-container>
</template>

<script lang="ts" setup>
  // The live feed of an event (/termine/:id/feed): posts newest first (pinned on top), likes, a bell for push, and for
  // writers a composer. Only the audience can open it; everybody else is sent back to the event.
  import type { Event, EventPost, GalleryPhoto } from '@/types/db'
  import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
  import { useRoute, useRouter } from 'vue-router'
  import PostCard from '@/components/feed/PostCard.vue'
  import PostComposer from '@/components/feed/PostComposer.vue'
  import FormDialog from '@/components/FormDialog.vue'
  import PageTitle from '@/components/PageTitle.vue'
  import { confirm } from '@/composables/confirm'
  import { useNotify } from '@/composables/notify'
  import { usePush } from '@/composables/push'
  import { describeError, supabase } from '@/plugins/supabase'
  import { useSessionStore } from '@/stores/session'
  import { signedUrls } from '@/utils/storage'

  const PAGE = 20
  const route = useRoute()
  const router = useRouter()
  const session = useSessionStore()
  const notify = useNotify()
  const push = usePush()

  const id = computed(() => route.params.id as string)
  const event = ref<Pick<Event, 'id' | 'title' | 'organization_id'> | null>(null)
  const posts = ref<EventPost[]>([])
  const photos = ref<GalleryPhoto[]>([])
  const urls = ref<Record<string, string>>({})
  const liked = ref(new Set<string>())
  const subscribed = ref(false)
  const loading = ref(true)
  const loadingMore = ref(false)
  const hasMore = ref(false)
  const newCount = ref(0)
  const togglingBell = ref(false)
  const editing = ref(false)
  const editText = ref('')
  let editPost: EventPost | null = null
  let channel: ReturnType<typeof supabase.channel> | null = null

  const canWrite = computed(() => session.can('feed.write'))
  const photosOf = (postId: string) => photos.value.filter(p => (p as GalleryPhoto & { post_id?: string }).post_id === postId)

  const byPinned = (list: EventPost[]) => list.toSorted((a, b) => Number(b.pinned) - Number(a.pinned) || b.created_at.localeCompare(a.created_at))

  /** the first page (and what changed since) */
  async function reload () {
    newCount.value = 0
    const { data, error } = await supabase.from('event_posts').select('*').eq('event_id', id.value).order('created_at', { ascending: false }).limit(PAGE)
    if (error) {
      notify.error(describeError(error))
      return
    }
    posts.value = byPinned((data ?? []) as EventPost[])
    hasMore.value = (data?.length ?? 0) === PAGE
    await loadDetails(posts.value)
  }

  async function loadDetails (list: EventPost[]) {
    if (list.length === 0) {
      return
    }
    const ids = list.map(p => p.id)
    const [ph, lk] = await Promise.all([
      supabase.from('gallery_photos').select('*').in('post_id', ids).neq('review', 'blocked').order('taken_at'),
      supabase.from('post_likes').select('post_id').in('post_id', ids),
    ])
    const known = new Set(photos.value.map(p => p.id))
    photos.value = [...photos.value.filter(p => !ids.includes((p as GalleryPhoto & { post_id?: string }).post_id ?? '')), ...((ph.data ?? []) as GalleryPhoto[])]
    liked.value = new Set([...liked.value, ...((lk.data ?? []) as Array<{ post_id: string }>).map(l => l.post_id)])
    urls.value = { ...urls.value, ...await signedUrls('gallery', ((ph.data ?? []) as GalleryPhoto[]).filter(p => !known.has(p.id)).map(p => p.thumbnail_path)) }
  }

  async function loadMore () {
    loadingMore.value = true
    const oldest = posts.value.findLast(p => !p.pinned)?.created_at ?? posts.value.at(-1)!.created_at
    const { data } = await supabase.from('event_posts').select('*').eq('event_id', id.value).lt('created_at', oldest).order('created_at', { ascending: false }).limit(PAGE)
    const more = (data ?? []) as EventPost[]
    posts.value = byPinned([...posts.value, ...more.filter(m => !posts.value.some(p => p.id === m.id))])
    hasMore.value = more.length === PAGE
    await loadDetails(more)
    loadingMore.value = false
  }

  async function more (paths: string[]) {
    urls.value = { ...urls.value, ...await signedUrls('gallery', paths) }
  }

  async function toggleLike (p: EventPost) {
    const was = liked.value.has(p.id)
    // optimistic: the heart and the count change at once, the database answer corrects it
    liked.value = new Set(was ? [...liked.value].filter(x => x !== p.id) : [...liked.value, p.id])
    p.like_count = Math.max(0, p.like_count + (was ? -1 : 1))
    const { error } = was
      ? await supabase.from('post_likes').delete().eq('post_id', p.id).eq('account_id', session.me!.account_id)
      : await supabase.from('post_likes').insert({ organization_id: p.organization_id, post_id: p.id })
    if (error) {
      notify.error(describeError(error))
      await reload()
    }
  }

  async function togglePin (p: EventPost) {
    const { error } = await supabase.from('event_posts').update({ pinned: !p.pinned }).eq('id', p.id)
    if (error) {
      notify.error(describeError(error))
      return
    }
    p.pinned = !p.pinned
    posts.value = byPinned(posts.value)
  }

  function startEdit (p: EventPost) {
    editPost = p
    editText.value = p.body
    editing.value = true
  }

  async function saveEdit () {
    const { error } = await supabase.from('event_posts')
      .update({ body: editText.value.trim(), updated_at: new Date().toISOString(), updated_by: session.me!.account_id })
      .eq('id', editPost!.id)
    if (error) {
      notify.error(describeError(error))
      return false
    }
    await reload()
    return true
  }

  async function remove (p: EventPost) {
    if (!await confirm({ title: 'Beitrag löschen?', text: 'Fotos und Videos bleiben in der Galerie des Termins.' })) {
      return
    }
    const { error } = await supabase.from('event_posts').delete().eq('id', p.id)
    if (error) {
      notify.error(describeError(error))
      return
    }
    posts.value = posts.value.filter(x => x.id !== p.id)
  }

  async function toggleBell () {
    togglingBell.value = true
    try {
      if (subscribed.value) {
        const { error } = await supabase.from('feed_subscriptions').delete().eq('event_id', id.value).eq('account_id', session.me!.account_id)
        if (error) {
          throw error
        }
      } else {
        if (!push.subscribed.value) {
          await push.subscribe()
        }
        const { error } = await supabase.from('feed_subscriptions').upsert({ organization_id: event.value!.organization_id, event_id: id.value })
        if (error) {
          throw error
        }
      }
      subscribed.value = !subscribed.value
    } catch (error) {
      notify.error(describeError(error as Error))
    } finally {
      togglingBell.value = false
    }
  }

  onMounted(async () => {
    push.refresh()
    // only the audience (and writers) get to see a feed at all
    const feeds = await supabase.rpc('my_feeds')
    const mine = ((feeds.data ?? []) as Array<{ event_id: string }>).some(f => f.event_id === id.value)
    if (!mine) {
      notify.error('Dieser Live-Feed ist nicht für dich.')
      router.replace({ name: 'event', params: { id: id.value } })
      return
    }
    const { data } = await supabase.from('events').select('id, title, organization_id').eq('id', id.value).maybeSingle()
    event.value = data as typeof event.value
    const sub = await supabase.from('feed_subscriptions').select('event_id').eq('event_id', id.value).maybeSingle()
    subscribed.value = !!sub.data
    await reload()
    loading.value = false
    // new posts of others show as a pill instead of jumping around under the reader's thumb
    channel = supabase.channel(`feed-${id.value}`)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'event_posts', filter: `event_id=eq.${id.value}` }, payload => {
        if (!posts.value.some(p => p.id === (payload.new as EventPost).id)) {
          newCount.value++
        }
      })
      .subscribe()
  })
  onBeforeUnmount(() => {
    channel?.unsubscribe()
  })
</script>
