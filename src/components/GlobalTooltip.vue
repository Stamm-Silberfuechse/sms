<template>
  <v-tooltip
    content-class="global-tooltip"
    location="bottom"
    :model-value="visible"
    :target="target ?? undefined"
    :text="text"
  />
</template>

<script lang="ts" setup>
  // One tooltip for the whole app (#131): icon-only buttons and links show their label (aria-label, or title) in a Vuetify tooltip when
  // the mouse rests on them or the keyboard focuses them, instead of the browser's own white box. Elements with visible text get none.
  // No tooltip on touch screens (there is no hover) and none for the text of the element's own.
  import { onBeforeUnmount, onMounted, ref } from 'vue'

  const DELAY = 400
  const target = ref<HTMLElement | null>(null)
  const text = ref('')
  const visible = ref(false)
  let timer = 0

  /** the nearest element that names itself with a label but shows no text */
  function labelled (from: EventTarget | null): HTMLElement | null {
    const el = (from as HTMLElement | null)?.closest?.<HTMLElement>('[aria-label], [title], [data-tooltip]') ?? null
    if (!el || el.closest('[data-no-tooltip]')) {
      return null
    }
    const label = el.dataset.tooltip ?? el.getAttribute('aria-label') ?? el.getAttribute('title') ?? ''
    if (!label || (el.dataset.tooltip === undefined && (el.textContent ?? '').trim() !== '')) {
      return null
    }
    // the browser's own box would show next to ours
    if (el.hasAttribute('title')) {
      el.dataset.tooltip = el.dataset.tooltip ?? el.getAttribute('title') ?? ''
      el.removeAttribute('title')
    }
    return el
  }

  function show (el: HTMLElement | null, delay = DELAY) {
    hide()
    if (!el) {
      return
    }
    timer = window.setTimeout(() => {
      target.value = el
      text.value = el.dataset.tooltip ?? el.getAttribute('aria-label') ?? ''
      visible.value = text.value !== ''
    }, delay)
  }

  function hide () {
    window.clearTimeout(timer)
    visible.value = false
  }

  function over (e: PointerEvent) {
    if (e.pointerType === 'mouse') {
      show(labelled(e.target))
    }
  }
  function out (e: PointerEvent) {
    if (e.pointerType === 'mouse') {
      hide()
    }
  }
  function focus (e: FocusEvent) {
    // only for the keyboard: a clicked button keeps its focus without a tooltip
    if ((e.target as HTMLElement).matches?.(':focus-visible')) {
      show(labelled(e.target), 100)
    }
  }

  onMounted(() => {
    document.addEventListener('pointerover', over)
    document.addEventListener('pointerout', out)
    document.addEventListener('pointerdown', hide, true)
    document.addEventListener('focusin', focus)
    document.addEventListener('focusout', hide)
    document.addEventListener('keydown', hide, true)
    document.addEventListener('scroll', hide, true)
  })

  onBeforeUnmount(() => {
    document.removeEventListener('pointerover', over)
    document.removeEventListener('pointerout', out)
    document.removeEventListener('pointerdown', hide, true)
    document.removeEventListener('focusin', focus)
    document.removeEventListener('focusout', hide)
    document.removeEventListener('keydown', hide, true)
    document.removeEventListener('scroll', hide, true)
    hide()
  })
</script>
