import { describe, expect, it } from 'vitest'
import { darkVariant, isHex, luminance, paletteKey, themeColor } from './colors'

describe('palette colors', () => {
  it('names theme colors and reads them back', () => {
    expect(themeColor('forest')).toBe('pal-forest')
    expect(paletteKey('pal-forest')).toBe('forest')
    expect(paletteKey('orange')).toBeNull()
    expect(paletteKey(null)).toBeNull()
  })

  it('lightens dark colors for dark mode and keeps light ones', () => {
    expect(luminance(darkVariant('#0D47A1'))).toBeGreaterThanOrEqual(0.18)
    expect(darkVariant('#FFC107')).toBe('#FFC107')
    expect(darkVariant('#000000')).not.toBe('#000000')
  })

  it('checks hex values', () => {
    expect(isHex('#a1B2c3')).toBe(true)
    expect(isHex('red')).toBe(false)
    expect(isHex('#abc')).toBe(false)
  })
})
