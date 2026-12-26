<template>
  <v-card variant="flat">
    <v-card-text>
      <v-textarea
        v-model="text"
        auto-grow
        counter="2000"
        hide-details="auto"
        label="Was ist heute passiert?"
        rows="2"
      />

      <div v-if="files.length > 0" class="chosen">
        <div v-for="(f, i) in files" :key="i" class="chosen__item">
          <template v-if="isVideoFile(f)">
            <video muted playsinline preload="metadata" :src="previews[i]" />
            <v-icon class="chosen__play" color="white" icon="mdi-play-circle" />
          </template>

          <img v-else alt="" :src="previews[i]">

          <v-btn
            :aria-label="isVideoFile(f) ? 'Video entfernen' : 'Foto entfernen'"
            class="chosen__remove"
            density="compact"
            icon="mdi-close"
            size="x-small"
            @click="remove(i)"
          />
        </div>
      </div>

      <p class="text-body-small text-medium-emphasis mt-2">
        Keine Nachnamen von Kindern. Fotos und Videos erscheinen auch in der Galerie des Termins, die alle Mitglieder sehen.
      </p>
    </v-card-text>

    <v-card-actions>
      <v-btn
        :disabled="busy || files.length >= 20"
        prepend-icon="mdi-image-plus-outline"
        variant="text"
        @click="input?.click()"
      >
        Fotos
      </v-btn>

      <v-btn
        data-test="feed-video-button"
        :disabled="busy || files.length >= 20"
        prepend-icon="mdi-video-plus-outline"
        variant="text"
        @click="videoInput?.click()"
      >
        Video
      </v-btn>

      <span v-if="busy" class="text-body-medium text-medium-emphasis">{{ status }}</span>

      <v-spacer />

      <v-btn
        color="primary"
        :disabled="!text.trim() && files.length === 0"
        :loading="busy"
        variant="flat"
        @click="post"
      >
        {{ failed ? 'Erneut versuchen' : 'Posten' }}
      </v-btn>
    </v-card-actions>

    <input
      ref="input"
      accept="image/*"
      class="d-none"
      multiple
      type="file"
      @change="picked"
    >

    <input
      ref="videoInput"
      accept="video/mp4,video/quicktime,video/webm,.mp4,.m4v,.mov,.webm"
      class="d-none"
      data-test="feed-video-input"
      multiple
      type="file"
      @change="picked"
    >
  </v-card>
</template>

<script lang="ts" setup>
  // Writes a post: text and up to 20 photos and videos. They go into the event's gallery first, then the post is created and
  // they are attached. A failed upload keeps text and files so the post can be tried again on a bad connection; a video
  // continues where it stopped (resumable upload, #71).
  import type { Event } from '@/types/db'
  import { computed, onBeforeUnmount, ref, watch } from 'vue'
  import { useNotify } from '@/composables/notify'
  import { describeError, supabase } from '@/plugins/supabase'
  import { useSessionStore } from '@/stores/session'
  import { galleryForEvent, uploadPhoto, uploadVideo } from '@/utils/gallery'
  import { MAX_VIDEO_BYTES, videoType } from '@/utils/videos'

  const props = defineProps<{ event: Pick<Event, 'id' | 'title' | 'organization_id'> }>()
  const emit = defineEmits<{ posted: [] }>()

  const session = useSessionStore()
  const notify = useNotify()
  const input = ref<HTMLInputElement>()
  const videoInput = ref<HTMLInputElement>()
  const draftKey = `sms-feed-draft-${props.event.id}`
  const text = ref((() => {
    try {
      return localStorage.getItem(draftKey) ?? ''
    } catch {
      return ''
    }
  })())
  const files = ref<File[]>([])
  const previews = ref<string[]>([])
  const busy = ref(false)
  const failed = ref(false)
  const done = ref(0)
  // how far the video on its way is (percent), null while photos go up
  const percent = ref<number | null>(null)
  const isVideoFile = (f: File) => !f.type.startsWith('image/') && videoType(f) !== null
  const status = computed(() => {
    const current = files.value[Math.min(done.value, files.value.length - 1)]
    const what = current && isVideoFile(current) ? 'Video' : 'Foto'
    return `${what} ${Math.min(done.value + 1, files.value.length)} von ${files.value.length}${percent.value === null ? '' : ` (${percent.value} %)`} …`
  })
  /** photos already stored when a try fails halfway, so a retry doesn't upload them twice */
  const stored = new Map<File, string>()

  watch(text, value => {
    try {
      if (value) {
        localStorage.setItem(draftKey, value)
      } else {
        localStorage.removeItem(draftKey)
      }
    } catch {
      // the draft just isn't kept
    }
  })

  function picked (e: globalThis.Event) {
    const all = [...((e.target as HTMLInputElement).files ?? [])].filter(f => f.type.startsWith('image/') || isVideoFile(f))
    ;(e.target as HTMLInputElement).value = ''
    const big = all.filter(f => isVideoFile(f) && f.size > MAX_VIDEO_BYTES)
    if (big.length > 0) {
      notify.error(`${big.map(f => f.name).join(', ')}: größer als ${Math.round(MAX_VIDEO_BYTES / 1024 / 1024)} MB. Kürze das Video am Handy und versuch es dann noch einmal.`)
    }
    const list = all.filter(f => !big.includes(f))
    files.value = [...files.value, ...list].slice(0, 20)
    refreshPreviews()
  }

  function remove (i: number) {
    stored.delete(files.value[i]!)
    files.value = files.value.filter((_, j) => j !== i)
    refreshPreviews()
  }

  function refreshPreviews () {
    for (const url of previews.value) {
      URL.revokeObjectURL(url)
    }
    previews.value = files.value.map(f => URL.createObjectURL(f))
  }
  onBeforeUnmount(() => {
    for (const url of previews.value) {
      URL.revokeObjectURL(url)
    }
  })

  async function post () {
    busy.value = true
    failed.value = false
    done.value = stored.size
    try {
      const gallery = await galleryForEvent(props.event.organization_id, props.event)
      const self = session.selfPerson
      for (const file of files.value) {
        if (!stored.has(file)) {
          const extra = { photographerPersonId: self?.id ?? null }
          if (isVideoFile(file)) {
            percent.value = 0
            const video = await uploadVideo(gallery, file, { ...extra, onProgress: (sent, size) => {
              percent.value = Math.floor((sent / Math.max(1, size)) * 100)
            } })
            stored.set(file, video.id)
          } else {
            const photo = await uploadPhoto(gallery, file, extra)
            stored.set(file, photo.id)
          }
          percent.value = null
        }
        done.value = stored.size
      }
      const { data, error } = await supabase.from('event_posts')
        .insert({ organization_id: props.event.organization_id, event_id: props.event.id, body: text.value.trim(), author_person_id: self?.id ?? null })
        .select('id')
        .single()
      if (error) {
        throw error
      }
      if (stored.size > 0) {
        const attach = await supabase.from('gallery_photos').update({ post_id: data.id }).in('id', [...stored.values()])
        if (attach.error) {
          throw attach.error
        }
      }
      text.value = ''
      files.value = []
      stored.clear()
      refreshPreviews()
      emit('posted')
    } catch (error) {
      failed.value = true
      notify.error(`Der Beitrag wurde nicht gepostet: ${describeError(error as Error)}`)
    } finally {
      busy.value = false
      percent.value = null
    }
  }
</script>

<style scoped>
.chosen { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 8px; }
.chosen__item { position: relative; width: 72px; height: 72px; }
.chosen__item img, .chosen__item video { width: 100%; height: 100%; object-fit: cover; border-radius: 6px; background: #263238; }
.chosen__play { position: absolute; top: 50%; left: 50%; transform: translate(-50%, -50%); pointer-events: none; }
.chosen__remove { position: absolute; top: 2px; right: 2px; }
</style>
