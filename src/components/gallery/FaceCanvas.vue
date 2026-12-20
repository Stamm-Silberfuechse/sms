<template>
  <div class="face-canvas" :style="frameStyle">
    <img
      alt=""
      class="face-canvas__img"
      draggable="false"
      :src="src"
      @load="onLoad"
    >

    <!-- drawing surface: drag to box a face; a click on the empty photo clears the selection -->
    <div
      ref="surface"
      class="face-canvas__surface"
      @pointercancel="cancel"
      @pointerdown="start"
      @pointermove="move"
      @pointerup="end"
    >
      <div
        v-for="m in marks"
        :key="m.id"
        :class="['face-box', `face-box--${m.color}`, { 'face-box--selected': m.id === selected, 'face-box--dashed': m.dashed }]"
        :style="boxStyle(m.box)"
        @pointerdown.stop="emit('select', m.id)"
      >
        <span class="face-box__label">{{ m.label }}</span>
      </div>

      <div v-if="pending" class="face-box face-box--primary face-box--selected face-box--dashed" :style="boxStyle(pending)">
        <span class="face-box__label">Wer ist das?</span>
      </div>

      <div v-if="draft" class="face-box face-box--primary face-box--dashed" :style="boxStyle(draft)" />
    </div>
  </div>
</template>

<script lang="ts" setup>
  // A photo with boxes around faces. Drag on the photo to draw a box (mouse, pen or finger); click a
  // box to select it. Boxes are relative to the image (0..1), like the face recognition will write them.
  import { computed, ref } from 'vue'

  export interface Box { x: number, y: number, w: number, h: number }
  export interface Mark { id: string, box: Box, label: string, color: 'success' | 'error' | 'warning' | 'grey' | 'primary', dashed?: boolean }

  const props = withDefaults(defineProps<{
    src: string
    marks: Mark[]
    selected?: string | null
    /** a drawn box waiting for its person */
    pending?: Box | null
    /** the frame's height limit, e.g. "70vh" */
    maxHeight?: string
  }>(), { selected: null, pending: null, maxHeight: '72vh' })
  const emit = defineEmits<{ draw: [box: Box], select: [id: string | null] }>()

  const MIN = 0.015
  const surface = ref<HTMLElement>()
  const ratio = ref(1.5)
  const draft = ref<Box | null>(null)
  let origin: { x: number, y: number, id: number } | null = null

  // the frame has the photo's proportions, as large as fits
  const frameStyle = computed(() => ({
    aspectRatio: String(ratio.value),
    width: `min(100%, calc(${props.maxHeight} * ${ratio.value}))`,
  }))

  function onLoad (e: Event) {
    const img = e.target as HTMLImageElement
    if (img.naturalWidth && img.naturalHeight) {
      ratio.value = img.naturalWidth / img.naturalHeight
    }
  }

  const boxStyle = (b: Box) => ({ left: `${b.x * 100}%`, top: `${b.y * 100}%`, width: `${b.w * 100}%`, height: `${b.h * 100}%` })

  function point (e: PointerEvent) {
    const r = surface.value!.getBoundingClientRect()
    return {
      x: Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)),
      y: Math.min(1, Math.max(0, (e.clientY - r.top) / r.height)),
    }
  }

  function start (e: PointerEvent) {
    if (e.button !== 0) {
      return
    }
    const p = point(e)
    origin = { ...p, id: e.pointerId }
    surface.value!.setPointerCapture(e.pointerId)
  }

  function move (e: PointerEvent) {
    if (!origin || e.pointerId !== origin.id) {
      return
    }
    const p = point(e)
    draft.value = { x: Math.min(origin.x, p.x), y: Math.min(origin.y, p.y), w: Math.abs(p.x - origin.x), h: Math.abs(p.y - origin.y) }
  }

  function end (e: PointerEvent) {
    if (!origin || e.pointerId !== origin.id) {
      return
    }
    const box = draft.value
    origin = null
    draft.value = null
    if (box && box.w >= MIN && box.h >= MIN) {
      emit('draw', box)
    } else {
      emit('select', null)
    }
  }

  function cancel () {
    origin = null
    draft.value = null
  }
</script>

<style scoped>
.face-canvas {
  position: relative;
  margin: 0 auto;
  max-width: 100%;
  background: #111;
  border-radius: 8px;
  overflow: hidden;
  user-select: none;
}

.face-canvas__img {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  object-fit: contain;
}

.face-canvas__surface {
  position: absolute;
  inset: 0;
  cursor: crosshair;
  touch-action: none;
}

.face-box {
  position: absolute;
  border: 2px solid currentColor;
  border-radius: 6px;
  box-shadow: 0 0 0 1px rgb(0 0 0 / 0.5);
  cursor: pointer;
}

.face-box--dashed {
  border-style: dashed;
}

.face-box--selected {
  border-width: 3px;
  box-shadow: 0 0 0 2px rgb(255 255 255 / 0.9), 0 0 12px rgb(0 0 0 / 0.6);
}

.face-box--success { --c: rgb(var(--v-theme-success)); }
.face-box--error { --c: rgb(var(--v-theme-error)); }
.face-box--warning { --c: rgb(var(--v-theme-warning)); }
.face-box--grey { --c: #bdbdbd; }
.face-box--primary { --c: #fff; }

.face-box {
  color: var(--c);
}

/* the name under the box, white on the box's color (dark on the light ones) */
.face-box__label {
  position: absolute;
  left: 50%;
  top: 100%;
  transform: translate(-50%, 4px);
  padding: 1px 6px;
  border-radius: 4px;
  background: var(--c);
  color: #fff;
  font-size: 12px;
  line-height: 18px;
  white-space: nowrap;
  pointer-events: none;
}

.face-box--grey .face-box__label,
.face-box--primary .face-box__label {
  color: #212121;
}
</style>
