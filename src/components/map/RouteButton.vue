<template>
  <v-btn
    v-if="icon"
    aria-label="Route"
    icon="mdi-directions"
    size="small"
    variant="text"
    @click="open = true"
  />

  <v-btn
    v-else
    prepend-icon="mdi-directions"
    size="small"
    variant="text"
    @click="open = true"
  >Route</v-btn>

  <v-bottom-sheet v-model="open" max-width="480">
    <v-card data-test="route-sheet" title="Route mit …">
      <v-card-subtitle v-if="label" class="text-wrap">{{ label }}</v-card-subtitle>

      <v-list>
        <v-list-item
          v-for="a in apps"
          :key="a.key"
          :data-test="`route-${a.key}`"
          :href="a.href"
          :prepend-icon="a.icon"
          rel="noopener noreferrer"
          target="_blank"
          :title="a.title"
          @click="open = false"
        />
      </v-list>
    </v-card>
  </v-bottom-sheet>
</template>

<script lang="ts" setup>
  // "Route": opens a bottom sheet to choose the navigation app (Apple Karten, Google Maps, Waze, OpenStreetMap).
  import type { Point } from '@/utils/geo'
  import { computed, ref } from 'vue'
  import { routeApps } from '@/utils/geo'

  const props = defineProps<{ point: Point, label?: string, icon?: boolean }>()
  const open = ref(false)
  const apps = computed(() => routeApps(props.point, props.label))
</script>
