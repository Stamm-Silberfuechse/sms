<template>
  <div v-if="url || $slots.default" ref="banner" class="cover-banner mb-4" :class="{ 'cover-banner--empty': !url }">
    <v-img
      v-if="url"
      class="cover-banner__image"
      cover
      :position="`50% ${focus * 100}%`"
      :src="url"
    />

    <div v-if="$slots.default" class="cover-banner__actions"><slot /></div>
  </div>
</template>

<script lang="ts" setup>
  // Banner with the event's cover; the slot holds buttons (change/remove) for those who may edit.
  import { onBeforeUnmount, onMounted, ref, useTemplateRef, watchEffect } from 'vue'
  import { signedUrls } from '@/utils/storage'

  const props = withDefaults(defineProps<{ path?: string | null, focus?: number }>(), { path: null, focus: 0.5 })
  const url = ref<string | null>(null)
  const banner = useTemplateRef<HTMLElement>('banner')

  // parallax: the picture moves a little slower than the page (not with reduced motion)
  const PARALLAX = 28
  let frame = 0
  function shift () {
    frame = 0
    const el = banner.value
    if (!el) {
      return
    }
    const rect = el.getBoundingClientRect()
    const progress = (rect.top + rect.height / 2 - window.innerHeight / 2) / window.innerHeight
    el.style.setProperty('--parallax', `${Math.max(-1, Math.min(1, progress)) * PARALLAX}px`)
  }
  function onScroll () {
    frame ||= requestAnimationFrame(shift)
  }
  onMounted(() => {
    if (!window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      window.addEventListener('scroll', onScroll, { passive: true })
      shift()
    }
  })
  onBeforeUnmount(() => {
    window.removeEventListener('scroll', onScroll)
    cancelAnimationFrame(frame)
  })

  watchEffect(async () => {
    const path = props.path
    url.value = path ? (await signedUrls('gallery', [path]))[path] ?? null : null
  })
</script>

<style scoped>
.cover-banner {
  position: relative;
  border-radius: 12px;
  overflow: hidden;
}
.cover-banner {
  height: clamp(140px, 24vw, 320px);
}
.cover-banner--empty { height: auto; }
.cover-banner__image {
  position: absolute;
  inset: -28px 0;
  width: 100%;
  height: calc(100% + 56px);
  /* Vuetify caps v-img at the banner's height, which left a strip at the bottom */
  max-height: none;
  transform: translateY(var(--parallax, 0px));
  will-change: transform;
}
.cover-banner--empty { display: flex; }
.cover-banner__actions {
  position: absolute;
  right: 8px;
  bottom: 8px;
  display: flex;
  gap: 8px;
}
.cover-banner--empty .cover-banner__actions { position: static; width: 100%; }
</style>
