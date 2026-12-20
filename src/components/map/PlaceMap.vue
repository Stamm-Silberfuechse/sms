<template>
  <div ref="root" class="place-map" :style="{ height: typeof height === 'number' ? `${height}px` : height }" />
</template>

<script lang="ts" setup>
  // An OpenStreetMap map with markers (Leaflet). One marker: centered on it; several: all in view.
  // The map stays still until it's clicked or touched with two fingers, so scrolling the page over
  // it doesn't zoom it by accident.
  import type { Point } from '@/utils/geo'
  import L from 'leaflet'
  import { onBeforeUnmount, onMounted, ref, watch } from 'vue'
  import 'leaflet/dist/leaflet.css'

  export interface MapMarker extends Point {
    label?: string
    /** route or link to open when the marker's popup is clicked */
    to?: string
  }

  const props = withDefaults(defineProps<{
    markers: MapMarker[]
    height?: number | string
    zoom?: number
  }>(), { height: 220, zoom: 15 })
  const emit = defineEmits<{ select: [marker: MapMarker] }>()

  const root = ref<HTMLElement>()
  let map: L.Map | null = null
  let layer: L.LayerGroup | null = null

  // a pin in the app's color (Leaflet's default marker images don't survive bundling)
  const pin = L.divIcon({
    className: 'place-map__pin',
    html: '<i class="mdi mdi-map-marker"></i>',
    iconSize: [36, 36],
    iconAnchor: [18, 34],
    popupAnchor: [0, -30],
  })

  function draw () {
    if (!map || !layer) {
      return
    }
    layer.clearLayers()
    for (const m of props.markers) {
      const marker = L.marker([m.lat, m.lon], { icon: pin, title: m.label ?? '' }).addTo(layer)
      if (m.label) {
        marker.bindTooltip(m.label, { direction: 'top', offset: [0, -28] })
      }
      marker.on('click', () => emit('select', m))
    }
    if (props.markers.length === 1) {
      map.setView([props.markers[0]!.lat, props.markers[0]!.lon], props.zoom)
    } else if (props.markers.length > 1) {
      map.fitBounds(L.latLngBounds(props.markers.map(m => [m.lat, m.lon])), { padding: [32, 32], maxZoom: props.zoom })
    }
  }

  onMounted(() => {
    map = new L.Map(root.value!, { scrollWheelZoom: false, dragging: !L.Browser.mobile, attributionControl: true })
    L.tileLayer('/api/public/tiles/{z}/{x}/{y}.png', {
      maxZoom: 19,
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a>',
    }).addTo(map)
    map.attributionControl.setPrefix(false)
    layer = L.layerGroup().addTo(map)
    // wheel zoom and dragging once the user means the map
    map.on('click focus', () => {
      map?.scrollWheelZoom.enable()
      map?.dragging.enable()
    })
    draw()
  })

  watch(() => props.markers, draw, { deep: true })

  onBeforeUnmount(() => {
    map?.remove()
    map = null
  })
</script>

<style>
.place-map {
  width: 100%;
  border-radius: 8px;
  overflow: hidden;
  z-index: 0;
  background: rgb(var(--v-theme-surface-light));
}

.place-map__pin {
  color: rgb(var(--v-theme-primary));
  font-size: 36px;
  line-height: 36px;
  text-align: center;
  filter: drop-shadow(0 1px 1px rgb(0 0 0 / 0.4));
}

/* the map's own controls follow the theme a little */
.place-map .leaflet-control-attribution {
  font-size: 10px;
}

.v-theme--dark .place-map .leaflet-tile-pane {
  filter: brightness(0.75) contrast(1.1) saturate(0.8);
}
</style>
