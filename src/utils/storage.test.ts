import { describe, expect, it, vi } from 'vitest'

vi.mock('@/plugins/supabase', () => ({ supabase: {} }))
const { formatSize, safeFileName } = await import('./storage')

describe('file names and sizes', () => {
  it('makes object names safe', () => {
    expect(safeFileName('Foto (1).JPG')).toBe('foto-1.jpg')
    expect(safeFileName('Übersicht Pfingstlager 2027.pdf')).toBe('ubersicht-pfingstlager-2027.pdf')
    expect(safeFileName('...')).toBe('datei')
  })

  it('formats sizes in German', () => {
    expect(formatSize(0)).toBe('0 KB')
    expect(formatSize(300)).toBe('1 KB')
    expect(formatSize(2.5 * 1024 * 1024)).toBe('2,5 MB')
  })
})
