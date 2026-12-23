<template>
  <div ref="root" class="wall">
    <template v-for="(row, r) in rows" :key="r">
      <div v-if="dayLabels[row.indices[0]!]" class="wall__day text-title-small">{{ dayLabels[row.indices[0]!] }}</div>

      <div class="wall__row" :style="{ height: `${row.height}px` }">
        <button
          v-for="i in row.indices"
          :key="photos[i]!.id"
          :aria-label="photos[i]!.caption || `${isVideo(photos[i]!) ? 'Video' : 'Foto'} ${i + 1}`"
          :class="['tile', { selected: selection?.has(photos[i]!.id) }]"
          :style="{ width: `${(aspects[i] ?? 1) * row.height}px` }"
          type="button"
          @click="selecting ? toggle(photos[i]!) : $emit('open', i)"
        >
          <img alt="" decoding="async" loading="lazy" :src="urls[variantPath(photos[i]!.path, 'md')] ?? urls[photos[i]!.thumbnail_path]">

          <span v-if="isVideo(photos[i]!)" class="video-badge" data-test="video-badge">
            <v-icon icon="mdi-play" size="16" />{{ formatDuration(photos[i]!.duration) }}
          </span>

          <span v-if="badges?.[photos[i]!.id]" class="status" :title="badges[photos[i]!.id]!.title">
            <v-icon :color="badges[photos[i]!.id]!.color" :icon="badges[photos[i]!.id]!.icon" size="18" />
          </span>

          <span v-if="selecting" class="check">
            <v-icon :color="selection?.has(photos[i]!.id) ? 'primary' : 'white'" :icon="selection?.has(photos[i]!.id) ? 'mdi-check-circle' : 'mdi-checkbox-blank-circle-outline'" />
          </span>
        </button>
      </div>
    </template>
  </div>
</template>

<script lang="ts" setup>
  // Photos in justified rows with their natural proportions, separated by day when the gallery spans several.
  import type { GalleryPhoto } from '@/types/db'
  import { format, parseISO } from 'date-fns'
  import { de } from 'date-fns/locale'
  import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
  import { useDisplay } from 'vuetify'
  import { variantPath } from '@/utils/images'
  import { layoutRows } from '@/utils/photoWall'
  import { formatDuration, isVideo } from '@/utils/videos'

  const props = defineProps<{
    photos: GalleryPhoto[]
    urls: Record<string, string>
    badges?: Record<string, { icon: string, color: string, title: string, count?: number }>
    selecting?: boolean
    selection?: Set<string>
  }>()
  const emit = defineEmits<{ 'open': [index: number], 'update:selection': [selection: Set<string>] }>()

  const GAP = 4
  const { xs } = useDisplay()
  const root = ref<HTMLElement>()
  const width = ref(0)
  let observer: ResizeObserver | undefined

  const aspects = computed(() => props.photos.map(p => p.width && p.height ? p.width / p.height : (isVideo(p) ? 16 / 9 : 1)))
  const dayOf = (p: GalleryPhoto) => p.taken_at ? format(parseISO(p.taken_at), 'yyyy-MM-dd') : ''
  const multiDay = computed(() => new Set(props.photos.map(p => dayOf(p))).size > 1)
  const breaks = computed(() => props.photos.map((p, i) => multiDay.value && i > 0 && dayOf(p) !== dayOf(props.photos[i - 1]!)))
  const rows = computed(() => width.value > 0 ? layoutRows(aspects.value, width.value, xs.value ? 140 : 220, GAP, breaks.value) : [])
  /** label above the first row of every day (only for galleries of several days) */
  const dayLabels = computed(() => Object.fromEntries(props.photos.flatMap((p, i) => multiDay.value && (i === 0 || breaks.value[i]) && p.taken_at
    ? [[i, format(parseISO(p.taken_at), 'EEEE, d. MMMM', { locale: de })]]
    : [])))

  function toggle (p: GalleryPhoto) {
    const next = new Set(props.selection)
    if (!next.delete(p.id)) {
      next.add(p.id)
    }
    emit('update:selection', next)
  }

  onMounted(() => {
    width.value = root.value!.clientWidth
    observer = new ResizeObserver(() => {
      width.value = root.value!.clientWidth
    })
    observer.observe(root.value!)
  })
  onBeforeUnmount(() => observer?.disconnect())
</script>

<style scoped>
.wall { display: flex; flex-direction: column; gap: 4px; }
.wall__row { display: flex; gap: 4px; }
.wall__day { margin: 12px 0 4px; }
.tile {
  position: relative;
  flex: 0 0 auto;
  height: 100%;
  overflow: hidden;
  border-radius: 4px;
  background: rgb(var(--v-theme-surface-light));
  padding: 0;
  border: 0;
  cursor: pointer;
}
.tile img { width: 100%; height: 100%; object-fit: cover; display: block; }
.tile.selected { outline: 3px solid rgb(var(--v-theme-primary)); outline-offset: -3px; }
.status {
  position: absolute;
  left: 4px;
  bottom: 4px;
  display: flex;
  background: rgb(255 255 255 / 0.85);
  border-radius: 12px;
  padding: 1px 4px;
}
.check { position: absolute; top: 4px; right: 4px; filter: drop-shadow(0 0 2px rgb(0 0 0 / 0.6)); }
.video-badge {
  position: absolute;
  top: 4px;
  left: 4px;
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
</style>
