<template>
  <div
    ref="root"
    :class="['zoomable', { 'zoomable--zoomed': scale > 1 }]"
    @dblclick="toggle($event)"
    @pointercancel="release"
    @pointerdown="press"
    @pointermove="move"
    @pointerup="release"
    @wheel="wheel"
  >
    <img alt="" draggable="false" :src="src" :style="{ transform: `translate(${x}px, ${y}px) scale(${scale})` }">
  </div>
</template>

<script lang="ts" setup>
  // A photo that zooms: mouse wheel or trackpad pinch around the pointer, two-finger pinch, double
  // click/tap; dragged around while zoomed. Never smaller than fitting the screen.
  import { onBeforeUnmount, ref, watch } from 'vue'

  const props = defineProps<{ src: string }>()
  const scale = defineModel<number>('scale', { default: 1 })

  const MAX = 6
  const root = ref<HTMLElement>()
  const x = ref(0)
  const y = ref(0)
  const pointers = new Map<number, { x: number, y: number }>()
  let pinch: { distance: number, scale: number } | null = null
  let lastTap = 0

  /** zooms to `next`, keeping the point (cx, cy) - relative to the center - in place */
  function zoomTo (next: number, cx = 0, cy = 0) {
    const s = Math.min(MAX, Math.max(1, next))
    const factor = s / scale.value
    x.value = cx - (cx - x.value) * factor
    y.value = cy - (cy - y.value) * factor
    scale.value = s
    clamp()
  }

  /** the photo can't be dragged out of view */
  function clamp () {
    if (scale.value <= 1) {
      x.value = 0
      y.value = 0
      return
    }
    const box = root.value!.getBoundingClientRect()
    const limitX = (box.width * (scale.value - 1)) / 2
    const limitY = (box.height * (scale.value - 1)) / 2
    x.value = Math.min(limitX, Math.max(-limitX, x.value))
    y.value = Math.min(limitY, Math.max(-limitY, y.value))
  }

  function fromCenter (e: { clientX: number, clientY: number }) {
    const box = root.value!.getBoundingClientRect()
    return [e.clientX - box.left - box.width / 2, e.clientY - box.top - box.height / 2] as const
  }

  function wheel (e: WheelEvent) {
    // the wheel zooms; a trackpad pinch arrives as wheel with ctrl and needs a stronger factor
    e.preventDefault()
    const [cx, cy] = fromCenter(e)
    zoomTo(scale.value * Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.002)), cx, cy)
  }

  function toggle (e: MouseEvent) {
    const [cx, cy] = fromCenter(e)
    zoomTo(scale.value > 1 ? 1 : 2.5, cx, cy)
  }

  function press (e: PointerEvent) {
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY })
    if (pointers.size === 2) {
      const [a, b] = [...pointers.values()]
      pinch = { distance: Math.hypot(a!.x - b!.x, a!.y - b!.y), scale: scale.value }
    }
    // a double tap on touch screens (dblclick doesn't fire reliably there)
    if (e.pointerType === 'touch' && pointers.size === 1) {
      if (Date.now() - lastTap < 300) {
        toggle(e)
        lastTap = 0
      } else {
        lastTap = Date.now()
      }
    }
    if (scale.value > 1 || pointers.size === 2) {
      root.value?.setPointerCapture(e.pointerId)
      e.stopPropagation()
    }
  }

  function move (e: PointerEvent) {
    const last = pointers.get(e.pointerId)
    if (!last) {
      return
    }
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY })
    if (pinch && pointers.size === 2) {
      const [a, b] = [...pointers.values()]
      const [cx, cy] = fromCenter({ clientX: (a!.x + b!.x) / 2, clientY: (a!.y + b!.y) / 2 })
      zoomTo(pinch.scale * Math.hypot(a!.x - b!.x, a!.y - b!.y) / pinch.distance, cx, cy)
    } else if (scale.value > 1) {
      x.value += e.clientX - last.x
      y.value += e.clientY - last.y
      clamp()
    }
  }

  function release (e: PointerEvent) {
    pointers.delete(e.pointerId)
    if (pointers.size < 2) {
      pinch = null
    }
  }

  function reset () {
    scale.value = 1
    clamp()
  }

  // another photo, or zoom changed from outside (buttons): start centered
  watch(() => props.src, reset)
  watch(scale, s => {
    if (s <= 1) {
      clamp()
    }
  })

  const onResize = () => clamp()
  window.addEventListener('resize', onResize)
  onBeforeUnmount(() => window.removeEventListener('resize', onResize))

  defineExpose({ zoomBy: (factor: number) => zoomTo(scale.value * factor), reset })
</script>

<style scoped>
.zoomable {
  position: relative;
  height: 100%;
  width: 100%;
  display: flex;
  align-items: center;
  justify-content: center;
  overflow: hidden;
  touch-action: pan-y;
  user-select: none;
}

.zoomable--zoomed {
  cursor: grab;
  touch-action: none;
}

.zoomable--zoomed:active {
  cursor: grabbing;
}

.zoomable img {
  max-width: 100%;
  max-height: 100%;
  object-fit: contain;
  transform-origin: center;
  transition: transform 0.08s ease-out;
  will-change: transform;
}
</style>
