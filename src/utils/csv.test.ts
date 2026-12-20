import { describe, expect, it } from 'vitest'
import { toCsv } from './csv'

describe('toCsv', () => {
  it('semicolons, BOM, quotes only where needed', () => {
    const csv = toCsv(['Nr', 'Name'], [[1, 'Müller; Max'], [2, 'Ole "Bär"'], [3, null]])
    expect(csv.startsWith('﻿Nr;Name\r\n')).toBe(true)
    expect(csv).toContain('1;"Müller; Max"\r\n')
    expect(csv).toContain('2;"Ole ""Bär"""\r\n')
    expect(csv).toContain('3;\r\n')
  })

  it('defuses text that Excel would run as a formula', () => {
    const csv = toCsv(['A'], [['=1+1'], ['+49 170 1234'], ['-2'], ['@SUM(A1)'], ['\t=x'], ['\r=x'], ['Meier =1']])
    expect(csv).toContain('\r\n\'=1+1\r\n')
    expect(csv).toContain('\r\n\'+49 170 1234\r\n')
    expect(csv).toContain('\r\n\'-2\r\n')
    expect(csv).toContain('\r\n\'@SUM(A1)\r\n')
    expect(csv).toContain('\r\n\'\t=x\r\n')
    expect(csv).toContain('\r\n"\'\r=x"\r\n')
    expect(csv).toContain('\r\nMeier =1\r\n')
  })

  it('leaves real numbers alone, also negative ones', () => {
    expect(toCsv(['A'], [[-5], [3.5]])).toContain('\r\n-5\r\n3.5\r\n')
  })
})
