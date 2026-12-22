<template>
  <!-- the offer at the first sign-in -->
  <v-dialog v-model="offering" max-width="460" persistent>
    <v-card data-test="tour-offer" title="Willkommen!">
      <v-card-text>
        Möchtest du eine kurze Einführung? Sie zeigt in ein paar Schritten, wo du in der App was findest – passend zu dem, was du hier machst.
        Du kannst sie jederzeit unter Einstellungen wiederholen.
      </v-card-text>

      <v-card-actions>
        <v-btn data-test="tour-never" @click="onboarding.end('skipped')">Nicht mehr fragen</v-btn>
        <v-spacer />
        <v-btn data-test="tour-later" @click="onboarding.later()">Später</v-btn>

        <v-btn
          color="primary"
          data-test="tour-start"
          variant="flat"
          @click="onboarding.start()"
        >Los geht’s</v-btn>
      </v-card-actions>
    </v-card>
  </v-dialog>

  <!-- the tour: a dark layer with a hole around the target, and a card next to it -->
  <Teleport v-if="step" to="body">
    <div class="tour" data-test="tour" @keydown="onKey">
      <div class="tour-blocker" />
      <div v-if="rect" class="tour-hole" :style="holeStyle" />
      <div v-else class="tour-scrim" />

      <v-card
        ref="card"
        aria-labelledby="tour-title"
        aria-live="polite"
        class="tour-card"
        elevation="8"
        role="dialog"
        :style="cardStyle"
        tabindex="-1"
      >
        <v-card-item>
          <v-card-subtitle>Schritt {{ onboarding.index.value + 1 }} von {{ onboarding.steps.value.length }}</v-card-subtitle>
          <v-card-title id="tour-title" class="text-wrap">{{ step.title }}</v-card-title>
        </v-card-item>

        <v-card-text>{{ step.text }}</v-card-text>

        <v-card-actions>
          <v-btn data-test="tour-skip" @click="onboarding.end('skipped')">{{ last ? 'Schließen' : 'Überspringen' }}</v-btn>
          <v-spacer />

          <v-btn
            v-if="onboarding.index.value > 0"
            data-test="tour-back"
            @click="onboarding.back()"
          >Zurück</v-btn>

          <v-btn
            color="primary"
            data-test="tour-next"
            variant="flat"
            @click="onboarding.next()"
          >{{ last ? 'Fertig' : 'Weiter' }}</v-btn>
        </v-card-actions>
      </v-card>
    </div>
  </Teleport>
</template>

<script lang="ts" setup>
  // The guided tour (#121). The layout hands the drawer over, so that navigation steps work on a phone as well.
  import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue'
  import { useOnboarding } from '@/composables/onboarding'

  const drawer = defineModel<boolean>('drawer', { default: false })
  /** the navigation is a drawer that has to be opened (tablet and phone), not a rail */
  const props = defineProps<{ temporary?: boolean }>()
  const onboarding = useOnboarding()
  const step = onboarding.step
  const offering = computed({
    get: () => onboarding.offering.value,
    set: () => undefined,
  })
  const last = computed(() => onboarding.index.value >= onboarding.steps.value.length - 1)

  const PAD = 6
  const GAP = 14
  const CARD_WIDTH = 360
  const card = ref<{ $el: HTMLElement } | null>(null)
  const rect = ref<DOMRect | null>(null)
  const view = ref({ width: window.innerWidth, height: window.innerHeight })
  let frame = 0

  const phone = computed(() => view.value.width < 600)

  // the target of the step, followed every frame while the tour runs (drawers slide, pages scroll)
  function measure () {
    view.value = { width: window.innerWidth, height: window.innerHeight }
    const target = step.value?.target ? document.querySelector<HTMLElement>(step.value.target) : null
    const box = target?.getBoundingClientRect()
    const next = box && box.width > 0 && box.height > 0 ? box : null
    const old = rect.value
    if (next?.x !== old?.x || next?.y !== old?.y || next?.width !== old?.width || next?.height !== old?.height) {
      rect.value = next
    }
    frame = requestAnimationFrame(measure)
  }

  watch(step, async s => {
    cancelAnimationFrame(frame)
    rect.value = null
    if (!s) {
      return
    }
    // a phone or tablet shows the navigation only as a drawer, opened for the steps that point into it; on a desktop
    // the navigation is a rail that always stays (#39: setting it here hid it for good)
    if (props.temporary) {
      drawer.value = Boolean(s.drawer)
    }
    await nextTick()
    if (s.target && !s.drawer) {
      document.querySelector(s.target)?.scrollIntoView({ block: 'center', behavior: 'instant' })
    }
    measure()
    await nextTick()
    card.value?.$el.focus({ preventScroll: true })
  }, { immediate: true })

  watch(() => onboarding.index.value, i => {
    if (i < 0 && props.temporary) {
      drawer.value = false
    }
  })

  onBeforeUnmount(() => cancelAnimationFrame(frame))

  const holeStyle = computed(() => {
    const r = rect.value!
    return {
      top: `${r.top - PAD}px`,
      left: `${r.left - PAD}px`,
      width: `${r.width + (PAD * 2)}px`,
      height: `${r.height + (PAD * 2)}px`,
    }
  })

  // next to the target (right of the navigation, otherwise below or above); a phone docks the card at the bottom or top
  const cardStyle = computed(() => {
    const { width, height } = view.value
    const r = rect.value
    if (phone.value) {
      const top = r !== null && r.top > height / 2
      return top ? { top: '12px', left: '12px', right: '12px' } : { bottom: '12px', left: '12px', right: '12px' }
    }
    const style: Record<string, string> = { width: `${CARD_WIDTH}px` }
    if (!r) {
      return { ...style, top: '50%', left: '50%', transform: 'translate(-50%, -50%)' }
    }
    const clamp = (v: number, max: number) => `${Math.max(12, Math.min(v, max))}px`
    if (r.right + GAP + CARD_WIDTH + 12 <= width && r.left < width / 3) {
      return { ...style, left: `${r.right + PAD + GAP}px`, top: clamp(r.top - 8, height - 280) }
    }
    const below = r.bottom + GAP + 220 < height
    return {
      ...style,
      left: clamp(r.left, width - CARD_WIDTH - 12),
      ...(below ? { top: `${r.bottom + PAD + GAP}px` } : { bottom: `${height - r.top + PAD + GAP}px` }),
    }
  })

  function onKey (e: KeyboardEvent) {
    switch (e.key) {
      case 'Escape': {
        void onboarding.end('skipped')

        break
      }
      case 'ArrowRight': {
        onboarding.next()

        break
      }
      case 'ArrowLeft': {
        onboarding.back()

        break
      }
    // No default
    }
  }
</script>

<style scoped>
.tour {
  position: fixed;
  inset: 0;
  z-index: 2400;
}

.tour-blocker {
  position: absolute;
  inset: 0;
}

.tour-scrim {
  position: absolute;
  inset: 0;
  background: rgb(0 0 0 / 55%);
}

.tour-hole {
  position: absolute;
  border-radius: 10px;
  box-shadow: 0 0 0 9999px rgb(0 0 0 / 55%);
  outline: 2px solid rgb(var(--v-theme-primary));
  pointer-events: none;
  transition: top 0.2s, left 0.2s, width 0.2s, height 0.2s;
}

.tour-card {
  position: absolute;
  max-width: calc(100vw - 24px);
}

@media (prefers-reduced-motion: reduce) {
  .tour-hole {
    transition: none;
  }
}
</style>
