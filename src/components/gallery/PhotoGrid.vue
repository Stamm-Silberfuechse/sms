<template>
  <div
    class="photo-grid"
    :class="{ 'photo-grid--zoomable': zoomable }"
    :style="{ '--tile': `${size}px` }"
    @pointercancel="release"
    @pointerdown="press"
    @pointermove="move"
    @pointerup="release"
    @wheel="wheel"
  >
    <button
      v-for="(p, i) in photos"
      :key="p.id"
      :aria-label="p.caption || `${isVideo(p) ? 'Video' : 'Foto'} ${i + 1}`"
      :class="['tile', { selected: selection?.has(p.id) }]"
      type="button"
      @click="selecting ? toggle(p) : $emit('open', i)"
    >
      <img alt="" decoding="async" loading="lazy" :src="urls[p.thumbnail_path]">

      <span v-if="isVideo(p)" class="video-badge" data-test="video-badge">
        <v-icon icon="mdi-play" size="16" />{{ formatDuration(p.duration) }}
      </span>

      <!-- public or not, and why (tooltip) -->
      <span v-if="badges?.[p.id]" class="status" :title="badges[p.id]!.title">
        <v-icon :color="badges[p.id]!.color" :icon="badges[p.id]!.icon" size="18" />
        <span v-if="badges[p.id]!.count" class="status__count">{{ badges[p.id]!.count }}</span>
      </span>

      <span v-if="selecting" class="check">
        <v-icon :color="selection?.has(p.id) ? 'primary' : 'white'" :icon="selection?.has(p.id) ? 'mdi-check-circle' : 'mdi-checkbox-blank-circle-outline'" />
      </span>
    </button>
  </div>
</template>

<script lang="ts" setup>
  import type { GalleryPhoto } from '@/types/db'
  import { computed } from 'vue'
  import { TILE_MAX, TILE_MIN, useTileSize } from '@/composables/tileSize'
  import { formatDuration, isVideo } from '@/utils/videos'

  const props = withDefaults(defineProps<{
    photos: GalleryPhoto[]
    /** signed URLs by storage path */
    urls: Record<string, string>
    /** per photo: whether it is public (icon, color, reason as title, number of people tagged) */
    badges?: Record<string, { icon: string, color: string, title: string, count?: number }>
    selecting?: boolean
    selection?: Set<string>
    /** minimal tile width in px; left out: the remembered size, zoomable by ctrl+wheel or a pinch */
    tile?: number
  }>(), { badges: undefined, selecting: false, selection: undefined, tile: undefined })
  const emit = defineEmits<{ 'open': [index: number], 'update:selection': [selection: Set<string>] }>()

  const { tile: remembered } = useTileSize()
  const zoomable = computed(() => props.tile === undefined)
  const size = computed(() => props.tile ?? remembered.value)

  const clampTile = (n: number) => Math.min(TILE_MAX, Math.max(TILE_MIN, n))

  // trackpad pinch (arrives as ctrl+wheel) and ctrl+mouse wheel
  function wheel (e: WheelEvent) {
    if (!zoomable.value || !e.ctrlKey) {
      return
    }
    e.preventDefault()
    remembered.value = clampTile(remembered.value * Math.exp(-e.deltaY * 0.01))
  }

  // two-finger pinch on touch screens
  const touches = new Map<number, { x: number, y: number }>()
  let pinch: { distance: number, tile: number } | null = null
  function distance () {
    const [a, b] = [...touches.values()]
    return Math.hypot(a!.x - b!.x, a!.y - b!.y)
  }

  function press (e: PointerEvent) {
    if (!zoomable.value || e.pointerType !== 'touch') {
      return
    }
    touches.set(e.pointerId, { x: e.clientX, y: e.clientY })
    if (touches.size === 2) {
      pinch = { distance: distance(), tile: remembered.value }
    }
  }

  function move (e: PointerEvent) {
    if (!touches.has(e.pointerId)) {
      return
    }
    touches.set(e.pointerId, { x: e.clientX, y: e.clientY })
    if (pinch && touches.size === 2) {
      remembered.value = clampTile(pinch.tile * distance() / pinch.distance)
    }
  }

  function release (e: PointerEvent) {
    touches.delete(e.pointerId)
    if (touches.size < 2) {
      pinch = null
    }
  }

  function toggle (p: GalleryPhoto) {
    const next = new Set(props.selection)
    if (next.has(p.id)) {
      next.delete(p.id)
    } else {
      next.add(p.id)
    }
    emit('update:selection', next)
  }
</script>

<style scoped>
.photo-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(min(var(--tile), 100%), 1fr));
  gap: 4px;
}

.photo-grid--zoomable {
  /* two fingers zoom the tiles, not the page */
  touch-action: pan-x pan-y;
}

.tile {
  position: relative;
  aspect-ratio: 1;
  overflow: hidden;
  border-radius: 4px;
  background: rgb(var(--v-theme-surface-light));
  padding: 0;
  border: 0;
  cursor: pointer;
}

.tile img {
  width: 100%;
  height: 100%;
  object-fit: cover;
  display: block;
  transition: transform 0.2s;
}

.tile:hover img {
  transform: scale(1.04);
}

.tile.selected {
  outline: 3px solid rgb(var(--v-theme-primary));
  outline-offset: -3px;
}

.tile.selected img {
  transform: scale(0.9);
}

.status__count {
  font-size: 12px;
  font-weight: 500;
  color: #333;
  padding-right: 2px;
}

.status {
  position: absolute;
  left: 4px;
  bottom: 4px;
  display: flex;
  gap: 2px;
  background: rgb(255 255 255 / 0.85);
  border-radius: 12px;
  padding: 1px 4px;
}

.check {
  position: absolute;
  top: 4px;
  right: 4px;
  filter: drop-shadow(0 0 2px rgb(0 0 0 / 0.6));
}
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
