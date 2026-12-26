<template>
  <v-card :class="{ 'post--pinned': post.pinned }" data-test="feed-post" variant="flat">
    <v-card-item>
      <template #prepend>
        <v-avatar color="primary" size="36" variant="tonal">{{ initials }}</v-avatar>
      </template>

      <v-card-title class="text-title-medium">{{ post.author_name || 'Leitung' }}</v-card-title>

      <v-card-subtitle>
        <span :title="format(parseISO(post.created_at), 'dd.MM.yyyy HH:mm')">{{ ago }}</span>
        <span v-if="post.updated_at"> · bearbeitet</span>

        <v-chip
          v-if="post.pinned"
          class="ml-2"
          prepend-icon="mdi-pin-outline"
          size="x-small"
          variant="tonal"
        >
          angeheftet
        </v-chip>
      </v-card-subtitle>

      <template v-if="canWrite" #append>
        <v-menu>
          <template #activator="{ props: activator }">
            <v-btn
              v-bind="activator"
              aria-label="Beitrag verwalten"
              icon="mdi-dots-vertical"
              variant="text"
            />
          </template>

          <v-list density="compact">
            <v-list-item prepend-icon="mdi-pencil-outline" title="Bearbeiten" @click="$emit('edit')" />
            <v-list-item :prepend-icon="post.pinned ? 'mdi-pin-off-outline' : 'mdi-pin-outline'" :title="post.pinned ? 'Lösen' : 'Anheften'" @click="$emit('pin')" />

            <v-list-item
              base-color="error"
              prepend-icon="mdi-delete-outline"
              title="Löschen"
              @click="$emit('remove')"
            />
          </v-list>
        </v-menu>
      </template>
    </v-card-item>

    <v-card-text v-if="post.body" class="pt-0">
      <!-- eslint-disable-next-line vue/no-v-html -- linkify escapes everything first -->
      <div class="post__text" :class="{ 'post__text--clamped': compact }" v-html="linkify(post.body)" />
    </v-card-text>

    <div v-if="layout.kind !== 'none'" :class="['post__photos', `post__photos--${layout.kind}`]">
      <button
        v-for="(p, i) in photos.slice(0, layout.shown)"
        :key="p.id"
        :aria-label="p.caption || `${isVideo(p) ? 'Video' : 'Foto'} ${i + 1}`"
        class="post__photo"
        type="button"
        @click="openAt(i)"
      >
        <img alt="" loading="lazy" :src="urls[p.thumbnail_path]">

        <span v-if="isVideo(p)" class="post__video" data-test="feed-video-badge">
          <v-icon icon="mdi-play" size="16" />{{ formatDuration(p.duration) }}
        </span>

        <span v-if="layout.more > 0 && i === layout.shown - 1" class="post__more">+{{ layout.more }}</span>
      </button>
    </div>

    <v-card-actions>
      <v-btn
        :aria-label="liked ? 'Gefällt mir nicht mehr' : 'Gefällt mir'"
        :color="liked ? 'primary' : undefined"
        :prepend-icon="liked ? 'mdi-heart' : 'mdi-heart-outline'"
        variant="text"
        @click="$emit('like')"
      >
        {{ post.like_count > 0 ? post.like_count : '' }}
      </v-btn>

      <v-btn
        v-if="canWrite && post.like_count > 0"
        size="small"
        variant="text"
        @click="showLikers"
      >
        Wer?
      </v-btn>

      <span v-if="likers.length > 0" class="text-body-small text-medium-emphasis">Gefällt: {{ likers.join(', ') }}</span>
    </v-card-actions>

    <PhotoLightbox
      v-model="lightbox"
      v-model:index="index"
      :photos="photos"
      :urls="urls"
      @need="paths => $emit('need', paths)"
    />
  </v-card>
</template>

<script lang="ts" setup>
  // One post of a live feed: author, time, text with links, photos in a compact layout, like button.
  import type { EventPost, GalleryPhoto } from '@/types/db'
  import { format, formatDistanceToNow, parseISO } from 'date-fns'
  import { de } from 'date-fns/locale'
  import { computed, ref } from 'vue'
  import PhotoLightbox from '@/components/gallery/PhotoLightbox.vue'
  import { supabase } from '@/plugins/supabase'
  import { photoLayout } from '@/utils/feed'
  import { linkify } from '@/utils/text'
  import { formatDuration, isVideo } from '@/utils/videos'

  const props = defineProps<{
    post: EventPost
    photos: GalleryPhoto[]
    urls: Record<string, string>
    liked: boolean
    canWrite: boolean
    compact?: boolean
  }>()
  defineEmits<{ like: [], edit: [], pin: [], remove: [], need: [paths: string[]] }>()

  const lightbox = ref(false)
  const index = ref(0)
  const likers = ref<string[]>([])
  const layout = computed(() => photoLayout(props.photos.length))
  const initials = computed(() => (props.post.author_name || 'L').split(' ').map(w => w.slice(0, 1)).join('').slice(0, 2))
  const ago = computed(() => formatDistanceToNow(parseISO(props.post.created_at), { addSuffix: true, locale: de }))

  function openAt (i: number) {
    index.value = i
    lightbox.value = true
  }

  async function showLikers () {
    const { data } = await supabase.rpc('post_likers', { post: props.post.id })
    likers.value = ((data ?? []) as Array<{ name: string }>).map(l => l.name)
  }
</script>

<style scoped>
.post--pinned { border-left: 3px solid rgb(var(--v-theme-primary)); }
.post__text { overflow-wrap: anywhere; }
.post__text :deep(a) { color: rgb(var(--v-theme-primary)); }
.post__text--clamped {
  display: -webkit-box;
  -webkit-line-clamp: 4;
  -webkit-box-orient: vertical;
  overflow: hidden;
}
.post__photos { display: grid; gap: 2px; }
.post__photo {
  position: relative;
  padding: 0;
  border: 0;
  background: rgb(var(--v-theme-surface-light));
  cursor: pointer;
  overflow: hidden;
}
.post__photo img { width: 100%; height: 100%; object-fit: cover; display: block; }
.post__photos--single .post__photo { max-height: 520px; }
.post__photos--pair { grid-template-columns: 1fr 1fr; }
.post__photos--pair .post__photo { aspect-ratio: 1; }
.post__photos--trio { grid-template-columns: 1fr 1fr; grid-template-rows: 1fr 1fr; aspect-ratio: 4 / 3; }
.post__photos--trio .post__photo:first-child { grid-row: 1 / 3; }
.post__photos--quad { grid-template-columns: 1fr 1fr; }
.post__photos--quad .post__photo { aspect-ratio: 4 / 3; }
.post__video {
  position: absolute;
  top: 6px;
  left: 6px;
  display: flex;
  align-items: center;
  gap: 2px;
  padding: 0 6px 0 2px;
  border-radius: 12px;
  background: rgb(0 0 0 / 0.6);
  color: #fff;
  font-size: 12px;
  font-weight: 500;
  pointer-events: none;
}
.post__more {
  position: absolute;
  inset: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  background: rgb(0 0 0 / 0.5);
  color: white;
  font-size: 28px;
}
</style>
