// The size of photo tiles in galleries: zoomed with buttons, ctrl+wheel or a pinch, remembered per device.
import { ref, watch } from 'vue'

const KEY = 'sms-photo-tile'
export const TILE_MIN = 72
export const TILE_MAX = 480
const STEPS = [72, 100, 140, 200, 280, 380, 480]

function stored (): number {
  // three columns on a phone, about seven on a laptop
  const fallback = window.innerWidth < 600 ? 100 : 140
  try {
    const n = Number(localStorage.getItem(KEY))
    return n >= TILE_MIN && n <= TILE_MAX ? n : fallback
  } catch {
    return fallback
  }
}

const tile = ref(stored())
watch(tile, n => {
  try {
    localStorage.setItem(KEY, String(Math.round(n)))
  } catch {
    // private mode: not remembered
  }
})

export function useTileSize () {
  /** next bigger (+1) or smaller (-1) step */
  function step (direction: 1 | -1) {
    const next = direction > 0 ? STEPS.find(s => s > tile.value + 1) : STEPS.findLast(s => s < tile.value - 1)
    tile.value = next ?? tile.value
  }
  return { tile, step, min: TILE_MIN, max: TILE_MAX }
}
