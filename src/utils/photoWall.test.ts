import { describe, expect, it } from 'vitest'
import { layoutRows } from './photoWall'

describe('layoutRows', () => {
  it('scales full rows to the width and keeps the last one at the target height', () => {
    const rows = layoutRows([1.5, 1.5, 1.5, 1.5, 1.5], 600, 200, 0)
    // 2 photos at 200 px are 600 px wide: a full row of exactly the target height
    expect(rows.map(r => r.indices)).toEqual([[0, 1], [2, 3], [4]])
    expect(rows[0]!.height).toBeCloseTo(200)
    expect(rows[2]!.height).toBe(200)
  })
  it('stretches a row that overshoots', () => {
    const [row] = layoutRows([2, 2], 500, 200, 10)
    // 2 * 2 * 200 = 800 >= 500: both in one row, height = (500 - 10) / 4
    expect(row!.indices).toEqual([0, 1])
    expect(row!.height).toBeCloseTo(122.5)
  })
  it('breaks rows at day boundaries', () => {
    const rows = layoutRows([1, 1, 1, 1], 1000, 200, 0, [false, false, true, false])
    expect(rows.map(r => r.indices)).toEqual([[0, 1], [2, 3]])
  })
  it('copes with missing sizes and nothing at all', () => {
    expect(layoutRows([0, Number.NaN], 400, 100, 0).flatMap(r => r.indices)).toEqual([0, 1])
    expect(layoutRows([], 400, 100, 0)).toEqual([])
  })
})
