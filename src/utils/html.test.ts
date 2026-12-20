// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'
import { safeHtml } from './html'

describe('safeHtml', () => {
  it('keeps the formatting of the editor', () => {
    const out = safeHtml('<h2>Titel</h2><p>Ein <strong>fetter</strong> Text</p><ul><li>eins</li></ul>')
    expect(out).toBe('<h2>Titel</h2><p>Ein <strong>fetter</strong> Text</p><ul><li>eins</li></ul>')
  })
  it('removes scripts, handlers, images and styles', () => {
    expect(safeHtml('<p onclick="x()">a</p><script>alert(1)</script>')).toBe('<p>a</p>')
    expect(safeHtml('<img src="x" onerror="alert(1)">b')).toBe('b')
    expect(safeHtml('<p style="color:red">c</p>')).toBe('<p>c</p>')
  })
  it('only lets web and mail links through, opened in a new tab', () => {
    expect(safeHtml('<a href="javascript:alert(1)">x</a>')).not.toContain('javascript')
    expect(safeHtml('<a href="https://example.org">x</a>')).toContain('href="https://example.org"')
    expect(safeHtml('<a href="https://example.org">x</a>')).toContain('target="_blank"')
    expect(safeHtml('<a href="https://example.org">x</a>')).toContain('rel="noopener"')
  })
})
