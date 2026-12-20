<template>
  <svg
    :aria-label="label"
    :class="['halstuch', { 'halstuch--muted': muted }]"
    :height="size"
    role="img"
    viewBox="0 0 48 48"
    :width="size"
  >
    <title v-if="label">{{ label }}</title>
    <!-- the neckerchief: a triangle with a rolled collar -->
    <g :class="`text-${color}`">
      <path d="M5 11 Q24 17 43 11 L25.2 43.2 Q24 45 22.8 43.2 Z" fill="currentColor" />
      <path d="M5 11 Q24 17 43 11 L42 15.5 Q24 21.5 6 15.5 Z" fill="currentColor" />
      <path d="M5 11 Q24 17 43 11 L42 15.5 Q24 21.5 6 15.5 Z" fill="black" opacity="0.18" />
    </g>
    <!-- the woggle (knot ring) -->
    <ellipse
      cx="24"
      cy="21.5"
      fill="#8d6e63"
      rx="4.2"
      ry="3.2"
      stroke="#5d4037"
      stroke-width="1"
    />
    <!-- the stage's badge -->
    <g v-if="badge" :class="`text-${badge}`">
      <circle
        cx="24"
        cy="31"
        fill="currentColor"
        r="6"
        stroke="white"
        stroke-width="1.5"
      />
    </g>
  </svg>
</template>

<script lang="ts" setup>
  // A Halstuch in its color with the stage's badge; muted: not (yet) reached.
  withDefaults(defineProps<{
    /** color of the neckerchief (Vuetify color name) */
    color: string
    /** color of the stage's badge */
    badge?: string | null
    size?: number | string
    muted?: boolean
    label?: string
  }>(), { badge: null, size: 40, muted: false, label: '' })
</script>

<style scoped>
.halstuch {
  flex: none;
  vertical-align: middle;
}

.halstuch--muted {
  filter: grayscale(1);
  opacity: 0.35;
}
</style>
