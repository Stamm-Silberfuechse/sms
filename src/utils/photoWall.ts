// Justified photo rows ("wall"): every row is as wide as the container, photos keep their aspect ratio.

export interface WallRow { indices: number[], height: number }

/**
 * Fills rows until the photos at `targetHeight` would be wider than `width`, then scales the row to fit exactly.
 * The last row keeps the target height (not stretched). `breakBefore[i]` forces a new row before photo i.
 */
export function layoutRows (aspects: readonly number[], width: number, targetHeight: number, gap: number, breakBefore: readonly boolean[] = []): WallRow[] {
  const rows: WallRow[] = []
  let current: number[] = []
  let sum = 0
  const close = (stretch: boolean) => {
    if (current.length === 0) {
      return
    }
    const room = width - gap * (current.length - 1)
    rows.push({ indices: current, height: stretch ? room / sum : targetHeight })
    current = []
    sum = 0
  }
  for (const [i, raw] of aspects.entries()) {
    const aspect = raw > 0 ? raw : 1
    if (breakBefore[i]) {
      close(false)
    }
    current.push(i)
    sum += aspect
    if (sum * targetHeight + gap * (current.length - 1) >= width) {
      close(true)
    }
  }
  close(false)
  return rows
}
