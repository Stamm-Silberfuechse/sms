import { describe, expect, it } from 'vitest'
import { linkify } from './text'

describe('linkify', () => {
  it('escapes HTML', () => {
    expect(linkify('<script>alert(1)</script> & "x"')).toBe('&lt;script&gt;alert(1)&lt;/script&gt; &amp; &quot;x&quot;')
  })
  it('turns line breaks into <br>', () => {
    expect(linkify('a\nb')).toBe('a<br>b')
  })
  it('makes links clickable without the trailing punctuation', () => {
    expect(linkify('Schau https://example.org/a?b=1, ok')).toBe('Schau <a href="https://example.org/a?b=1" rel="noopener" target="_blank">https://example.org/a?b=1</a>, ok')
  })
  it('does not link other schemes', () => {
    expect(linkify('javascript:alert(1)')).toBe('javascript:alert(1)')
  })
})
