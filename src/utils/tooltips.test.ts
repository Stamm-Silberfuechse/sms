// Every icon-only button needs a name (aria-label or title): the global tooltip (GlobalTooltip.vue) shows it, and screen readers read it (#131).
import { describe, expect, it } from 'vitest'

const files = import.meta.glob<string>('/src/**/*.vue', { query: '?raw', import: 'default', eager: true })

describe('icon buttons', () => {
  it('all have a label', () => {
    const missing: string[] = []
    for (const [file, source] of Object.entries(files)) {
      // the usage examples in comments do not count
      const code = source.replaceAll(/^\s*\/\/.*$/gm, '')
      for (const m of code.matchAll(/<v-btn\b([^>]*?)\/?>/g)) {
        const attrs = m[1]!
        if (/(?:^|\s)icon[="\s]/.test(attrs) && !/aria-label=|title=|data-tooltip/.test(attrs)) {
          missing.push(`${file}:${code.slice(0, m.index).split('\n').length}`)
        }
      }
    }
    expect(missing).toEqual([])
  })
})
