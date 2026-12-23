<template>
  <v-dialog v-model="open" fullscreen transition="fade-transition">
    <div
      ref="root"
      class="lightbox"
      tabindex="0"
      @keydown.esc="open = false"
      @keydown.left="zoomed || go(-1)"
      @keydown.minus="zoom(1 / 1.5)"
      @keydown.plus="zoom(1.5)"
      @keydown.right="zoomed || go(1)"
    >
      <div class="bar">
        <span class="text-body-medium text-truncate">{{ index + 1 }} / {{ photos.length }}<span v-if="current?.taken_at"> · {{ formatDateTime(current.taken_at) }}</span></span>
        <v-spacer />

        <v-btn
          v-if="!currentIsVideo"
          aria-label="Verkleinern"
          :disabled="!zoomed"
          icon="mdi-magnify-minus-outline"
          variant="text"
          @click="zoom(1 / 1.5)"
        />

        <v-btn
          v-if="!currentIsVideo"
          aria-label="Vergrößern"
          :disabled="scale >= 6"
          icon="mdi-magnify-plus-outline"
          variant="text"
          @click="zoom(1.5)"
        />

        <PhotoInfo
          v-if="info && current"
          :people="people?.[current.id]"
          :photo="current"
          :public-text="publicText?.[current.id]"
          @changed="emit('changed')"
        >
          <template #activator="{ props: activator }">
            <v-btn
              v-bind="activator"
              aria-label="Details"
              icon="mdi-information-outline"
              variant="text"
            />
          </template>
        </PhotoInfo>

        <slot name="actions" :photo="current" />

        <v-btn
          v-if="current && urls[current.path]"
          aria-label="Herunterladen"
          :href="urls[current.path]"
          icon="mdi-download"
          target="_blank"
          variant="text"
        />

        <v-btn aria-label="Schließen" icon="mdi-close" variant="text" @click="open = false" />
      </div>
      <!-- swiping changes the photo only while it isn't zoomed (then it drags the photo) -->
      <v-window v-model="index" class="stage" :show-arrows="photos.length > 1 && !mobile && !zoomed ? 'hover' : false" :touch="!zoomed">
        <v-window-item v-for="(p, i) in photos" :key="p.id" :value="i">
          <!-- a video plays as recorded (range requests let it start and seek without loading everything) -->
          <div v-if="i === index && isVideo(p)" class="frame">
            <video
              v-if="urls[p.path]"
              :key="urls[p.path]"
              class="video"
              controls
              data-test="lightbox-video"
              playsinline
              :poster="urls[picturePath(p)] ?? urls[p.thumbnail_path]"
              preload="metadata"
              :src="urls[p.path]"
            />

            <img v-else alt="" :src="urls[picturePath(p)] ?? urls[p.thumbnail_path]">
          </div>

          <ZoomableImage
            v-else-if="i === index"
            ref="zoomers"
            v-model:scale="scale"
            :src="urls[p.path] ?? urls[p.thumbnail_path] ?? ''"
          />

          <div v-else-if="Math.abs(i - index) <= 1" class="frame">
            <img alt="" :src="urls[picturePath(p)] ?? urls[p.thumbnail_path]">
          </div>
        </v-window-item>
      </v-window>

      <div v-if="current?.caption || current?.photographer_name || people?.[current?.id ?? '']" class="caption">
        <div v-if="current?.caption">{{ current.caption }}</div>

        <div v-if="current?.photographer_name" class="text-body-small">{{ currentIsVideo ? 'Video' : 'Foto' }}: {{ current.photographer_name }}</div>

        <div v-if="people?.[current!.id]" class="text-body-small people">
          <v-icon icon="mdi-account-multiple-outline" size="16" /> {{ people[current!.id] }}
        </div>
      </div>
    </div>
  </v-dialog>
</template>

<script lang="ts" setup>
  import type { GalleryPhoto } from '@/types/db'
  import { computed, nextTick, ref, watch } from 'vue'
  import { useDisplay } from 'vuetify'
  import { formatDateTime } from '@/utils/format'
  import { isVideo, picturePath } from '@/utils/videos'
  import PhotoInfo from './PhotoInfo.vue'
  import ZoomableImage from './ZoomableImage.vue'

  const props = defineProps<{
    photos: GalleryPhoto[]
    urls: Record<string, string>
    /** who is tagged, per photo id (for those who may see it) */
    people?: Record<string, string>
    /** whether each photo is public and why, per photo id (reviewers only) */
    publicText?: Record<string, string>
    /** show the details button (signed-in pages) */
    info?: boolean
  }>()
  const emit = defineEmits<{ need: [paths: string[]], changed: [] }>()
  const open = defineModel<boolean>({ default: false })
  const index = defineModel<number>('index', { default: 0 })
  const { smAndDown: mobile } = useDisplay()
  const root = ref<HTMLElement>()
  // the current photo's zoom (a ref inside v-for comes as an array)
  const zoomers = ref<InstanceType<typeof ZoomableImage>[]>([])
  const scale = ref(1)
  const zoomed = computed(() => scale.value > 1)

  const current = computed(() => props.photos[index.value])
  const currentIsVideo = computed(() => !!current.value && isVideo(current.value))

  function go (step: number) {
    const n = props.photos.length
    index.value = (index.value + step + n) % n
  }

  function zoom (factor: number) {
    zoomers.value[0]?.zoomBy(factor)
  }

  // full-size images are loaded for the current photo and its neighbours
  watch([open, index], async ([isOpen]) => {
    scale.value = 1
    if (!isOpen) {
      return
    }
    // a video's neighbours show its poster frame; the video itself is signed only when it is the current one
    const near = [index.value - 1, index.value, index.value + 1]
      .flatMap(i => {
        const p = props.photos[i]
        if (!p) {
          return []
        }
        return isVideo(p) ? [picturePath(p), ...(i === index.value ? [p.path] : [])] : [p.path]
      })
      .filter(p => !props.urls[p])
    if (near.length > 0) {
      emit('need', near)
    }
    await nextTick()
    root.value?.focus()
  }, { immediate: true })
</script>

<style scoped>
.lightbox {
  height: 100%;
  display: flex;
  flex-direction: column;
  background: #111;
  color: #eee;
  outline: none;
}

.bar {
  display: flex;
  align-items: center;
  padding: 4px 4px 4px 16px;
  color: #eee;
}

.bar :deep(.v-btn) {
  color: #eee;
}

.stage {
  flex: 1;
  min-height: 0;
}

.stage :deep(.v-window__container),
.stage :deep(.v-window-item) {
  height: 100%;
}

.frame {
  height: 100%;
  display: flex;
  align-items: center;
  justify-content: center;
}

.frame img,
.frame .video {
  max-width: 100%;
  max-height: 100%;
  object-fit: contain;
}

.frame .video {
  background: #000;
}

.people {
  opacity: 0.8;
}

.caption {
  padding: 8px 16px 16px;
  text-align: center;
}
</style>
