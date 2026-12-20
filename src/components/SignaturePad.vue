<template>
  <div class="signature-wrap">
    <canvas
      ref="canvas"
      aria-label="Feld zum Unterschreiben"
      class="signature-pad"
      data-test="signature-pad"
      role="img"
      @pointercancel="end"
      @pointerdown.prevent="start"
      @pointermove.prevent="move"
      @pointerup="end"
    />

    <div v-if="empty" class="signature-hint text-medium-emphasis">Hier unterschreiben</div>
  </div>
</template>

<script lang="ts" setup>
  // A white field to sign with finger, pen or mouse (#143). `dataUrl()` gives the picture as a PNG, `clear()` empties the field.
  import { onBeforeUnmount, onMounted, ref } from 'vue'

  const MIN_POINTS = 12
  const emit = defineEmits<{ change: [empty: boolean] }>()
  const canvas = ref<HTMLCanvasElement>()
  const empty = ref(true)
  let drawing = false
  let points = 0
  let last: { x: number, y: number } | null = null
  let observer: ResizeObserver | null = null

  function context () {
    return canvas.value!.getContext('2d')!
  }

  function paper () {
    const c = canvas.value!
    const ctx = context()
    ctx.fillStyle = '#ffffff'
    ctx.fillRect(0, 0, c.width, c.height)
    ctx.strokeStyle = '#111111'
    ctx.lineWidth = 2.5
    ctx.lineCap = 'round'
    ctx.lineJoin = 'round'
  }

  // one pixel per CSS pixel keeps the picture small; the field is cleared when its size changes
  function fit () {
    const c = canvas.value
    if (!c) {
      return
    }
    const width = Math.round(c.clientWidth)
    const height = Math.round(c.clientHeight)
    if (width > 0 && (c.width !== width || c.height !== height)) {
      c.width = width
      c.height = height
      clear()
    }
  }

  function at (e: PointerEvent) {
    const r = canvas.value!.getBoundingClientRect()
    return { x: e.clientX - r.left, y: e.clientY - r.top }
  }

  function start (e: PointerEvent) {
    drawing = true
    canvas.value!.setPointerCapture(e.pointerId)
    last = at(e)
    const ctx = context()
    ctx.beginPath()
    ctx.arc(last.x, last.y, 1.2, 0, Math.PI * 2)
    ctx.fillStyle = '#111111'
    ctx.fill()
    points++
  }

  function move (e: PointerEvent) {
    if (!drawing || !last) {
      return
    }
    const p = at(e)
    const ctx = context()
    ctx.beginPath()
    ctx.moveTo(last.x, last.y)
    ctx.lineTo(p.x, p.y)
    ctx.stroke()
    last = p
    points++
    if (empty.value && points >= MIN_POINTS) {
      empty.value = false
      emit('change', false)
    }
  }

  function end () {
    drawing = false
    last = null
  }

  function clear () {
    if (!canvas.value) {
      return
    }
    paper()
    points = 0
    empty.value = true
    emit('change', true)
  }

  /** the signature as a PNG data URL, or null while nothing has been drawn */
  function dataUrl (): string | null {
    return empty.value ? null : canvas.value!.toDataURL('image/png')
  }

  onMounted(() => {
    fit()
    observer = new ResizeObserver(fit)
    observer.observe(canvas.value!)
  })
  onBeforeUnmount(() => observer?.disconnect())

  defineExpose({ clear, dataUrl, empty })
</script>

<style scoped>
.signature-wrap {
  position: relative;
}

.signature-pad {
  display: block;
  width: 100%;
  height: 200px;
  background: #fff;
  border: 2px solid #9e9e9e;
  box-shadow: inset 0 1px 4px rgb(0 0 0 / 15%);
  border-radius: 8px;
  cursor: crosshair;
  touch-action: none;
}

.signature-hint {
  position: absolute;
  inset: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  color: #888;
  pointer-events: none;
}
</style>
