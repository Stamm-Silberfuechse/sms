// The organization's color palette: each color has a light and an optional dark value and becomes a Vuetify
// theme color "pal-<key>" in both themes, so color fields store that name and every component (color props,
// text-/bg- classes) follows light and dark mode.
import type { ThemeInstance } from 'vuetify'

export interface PaletteColor { organization_id: string, key: string, name: string, light: string, dark: string | null, sort: number }

export const PALETTE_PREFIX = 'pal-'

export const themeColor = (key: string) => PALETTE_PREFIX + key

/** the palette key of a stored color, or null for a built-in Vuetify color name */
export function paletteKey (value: string | null | undefined): string | null {
  return value?.startsWith(PALETTE_PREFIX) ? value.slice(PALETTE_PREFIX.length) : null
}

function channels (hex: string): [number, number, number] {
  const n = Number.parseInt(hex.slice(1), 16)
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255]
}

const toHex = (rgb: number[]) => '#' + rgb.map(c => Math.round(Math.min(255, Math.max(0, c))).toString(16).padStart(2, '0')).join('').toUpperCase()

/** relative luminance (WCAG), 0 = black, 1 = white */
export function luminance (hex: string): number {
  const [r, g, b] = channels(hex).map(c => {
    const s = c / 255
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4
  }) as [number, number, number]
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

/** a dark-mode value for a light one: dark colors are lightened until they stand out on a dark background */
export function darkVariant (hex: string): string {
  let rgb = channels(hex)
  for (let step = 0; step < 10 && luminance(toHex(rgb)) < 0.18; step++) {
    rgb = rgb.map(c => c + (255 - c) * 0.2) as [number, number, number]
  }
  return toHex(rgb)
}

export const isHex = (value: string | null | undefined) => !!value && /^#[0-9a-f]{6}$/i.test(value)

/** registers the palette as theme colors (again after a change; removed colors are dropped) */
export function applyPalette (theme: ThemeInstance, colors: PaletteColor[]) {
  for (const [name, t] of Object.entries(theme.themes.value)) {
    const dark = name === 'dark' || t.dark
    for (const key of Object.keys(t.colors)) {
      if (key.startsWith(PALETTE_PREFIX)) {
        delete t.colors[key]
      }
    }
    for (const c of colors) {
      t.colors[themeColor(c.key)] = dark ? (c.dark ?? darkVariant(c.light)) : c.light
    }
  }
}
