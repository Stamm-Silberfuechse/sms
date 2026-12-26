<template>
  <div class="cover" data-test="video-cover-picker">
    <div class="cover__preview">
      <img v-if="preview" alt="Gewähltes Bild" data-test="video-cover-preview" :src="preview">
      <v-progress-circular v-if="loading" class="cover__busy" color="white" indeterminate />
    </div>

    <div aria-label="Zeitleiste" class="cover__strip" role="group">
      <button
        v-for="(f, i) in strip"
        :key="i"
        :aria-label="`Bild bei ${formatDuration(f.at)}`"
        class="cover__frame"
        :class="{ 'cover__frame--near': Math.abs(f.at - at) < step / 2 }"
        type="button"
        @click="at = f.at"
      >
        <img v-if="f.url" alt="" :src="f.url">
      </button>
    </div>

    <v-slider
      v-model="at"
      color="primary"
      data-test="video-cover-slider"
      hide-details
      :max="max"
      :min="0"
      :step="0.1"
      thumb-label
    >
      <template #thumb-label="{ modelValue }">{{ formatDuration(modelValue) }}</template>
    </v-slider>

    <p class="text-body-small text-medium-emphasis">
      Ziehe den Regler oder tippe auf ein Bild der Zeitleiste. Das Bild bei {{ formatDuration(at) }} wird zum Cover.
    </p>

    <v-alert v-if="error" density="compact" type="warning" variant="tonal">{{ error }}</v-alert>
  </div>
</template>

<script lang="ts" setup>
  // Picks the cover of a video on its timeline (#70): a strip of frames and a slider, the chosen frame large above.
  // The frames are cut by sms-api (ffmpeg), so this works for every video, also one the browser can't play (HEVC).
  import type { GalleryPhoto } from '@/types/db'
  import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
  import { apiImage } from '@/utils/api'
  import { formatDuration } from '@/utils/videos'

  const STRIP = 8
  const props = defineProps<{ photo: Pick<GalleryPhoto, 'id' | 'duration'> }>()
  const at = defineModel<number>({ required: true })

  // a video without a known length (its poster was made on the server for the first time just now): the first minute
  const max = computed(() => Math.max(0.1, Math.floor((props.photo.duration ?? 60) * 10) / 10 - 0.1))
  const step = computed(() => max.value / STRIP)
  const strip = ref<Array<{ at: number, url: string }>>([])
  const preview = ref('')
  const loading = ref(false)
  const error = ref('')
  const urls = new Set<string>()
  let timer: ReturnType<typeof setTimeout> | undefined
  let asked = 0

  async function frame (seconds: number, size: number) {
    const { url } = await apiImage(`/videos/${props.photo.id}/frame?at=${seconds.toFixed(1)}&size=${size}`)
    urls.add(url)
    return url
  }

  async function loadStrip () {
    strip.value = Array.from({ length: STRIP }, (_, i) => ({ at: Math.round(((i + 0.5) * step.value) * 10) / 10, url: '' }))
    // one after the other: the server cuts at most two at a time anyway, and the preview should not wait behind all of them
    for (const f of strip.value) {
      try {
        f.url = await frame(f.at, 160)
      } catch {
        break
      }
    }
  }

  async function loadPreview () {
    const mine = ++asked
    loading.value = true
    try {
      const url = await frame(at.value, 640)
      if (mine === asked) {
        preview.value = url
        error.value = ''
      }
    } catch (error_) {
      if (mine === asked) {
        error.value = (error_ as Error).message
      }
    } finally {
      if (mine === asked) {
        loading.value = false
      }
    }
  }

  watch(at, () => {
    clearTimeout(timer)
    timer = setTimeout(loadPreview, 250)
  })

  onMounted(async () => {
    await loadPreview()
    await loadStrip()
  })

  onBeforeUnmount(() => {
    clearTimeout(timer)
    for (const url of urls) {
      URL.revokeObjectURL(url)
    }
  })
</script>

<style scoped>
.cover { display: flex; flex-direction: column; gap: 8px; }
.cover__preview {
  position: relative;
  aspect-ratio: 16 / 9;
  background: #263238;
  border-radius: 6px;
  overflow: hidden;
  display: flex;
  align-items: center;
  justify-content: center;
}
.cover__preview img { width: 100%; height: 100%; object-fit: contain; }
.cover__busy { position: absolute; }
.cover__strip { display: grid; grid-template-columns: repeat(8, 1fr); gap: 2px; }
.cover__frame {
  aspect-ratio: 16 / 9;
  padding: 0;
  border: 2px solid transparent;
  border-radius: 4px;
  background: rgb(var(--v-theme-surface-light));
  overflow: hidden;
  cursor: pointer;
}
.cover__frame img { width: 100%; height: 100%; object-fit: cover; display: block; }
.cover__frame--near { border-color: rgb(var(--v-theme-primary)); }
</style>
