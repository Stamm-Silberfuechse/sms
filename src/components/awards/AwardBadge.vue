<template>
  <Halstuch
    v-if="kind !== 'nadel'"
    :badge="badge"
    :color="color"
    :label="label"
    :muted="muted"
    :size="size"
  />

  <svg
    v-else
    :aria-label="label"
    :class="['pin', { 'pin--muted': muted }]"
    :height="size"
    role="img"
    viewBox="0 0 48 48"
    :width="size"
  >
    <title v-if="label">{{ label }}</title>
    <!-- ribbon in the award's color -->
    <g :class="`text-${color}`">
      <path d="M14 26 L10 45 L17.5 41 L21 46 L25 28 Z" fill="currentColor" />
      <path d="M34 26 L38 45 L30.5 41 L27 46 L23 28 Z" fill="currentColor" />
    </g>
    <!-- the pin: a disc in the stage's color with a star -->
    <g :class="`text-${badge ?? color}`">
      <circle
        cx="24"
        cy="18"
        fill="currentColor"
        r="14"
        stroke="white"
        stroke-width="1.5"
      />
    </g>

    <path
      d="M24 9.5 L26.4 15.4 L32.7 15.9 L27.9 20 L29.4 26.2 L24 22.9 L18.6 26.2 L20.1 20 L15.3 15.9 L21.6 15.4 Z"
      fill="white"
      opacity="0.85"
    />
  </svg>
</template>

<script lang="ts" setup>
  // An award as it is drawn: a Halstuch (neckerchief in the track's color, badge in the stage's) or a pin (disc in the stage's color on
  // a ribbon in the track's color). muted: not (yet) reached.
  import Halstuch from '@/components/awards/Halstuch.vue'

  withDefaults(defineProps<{
    kind?: 'halstuch' | 'nadel'
    color: string
    badge?: string | null
    size?: number | string
    muted?: boolean
    label?: string
  }>(), { kind: 'halstuch', badge: null, size: 40, muted: false, label: '' })
</script>

<style scoped>
.pin {
  flex: none;
  vertical-align: middle;
}

.pin--muted {
  opacity: 0.3;
  filter: grayscale(1);
}
</style>
