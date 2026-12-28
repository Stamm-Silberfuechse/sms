import { describe, expect, it } from 'vitest'
import { withScheme } from './mailScheme'

const html = '<style>@media (prefers-color-scheme: dark) { a { color: red } } @media (prefers-color-scheme:light) { a { color: blue } }</style>'

describe('withScheme', () => {
  it('dark: the dark rules always apply, the light ones never', () => {
    expect(withScheme(html, 'dark')).toBe('<style>@media (min-width: 0px) { a { color: red } } @media (max-width: 0px) { a { color: blue } }</style>')
  })

  it('light: the other way round', () => {
    expect(withScheme(html, 'light')).toBe('<style>@media (max-width: 0px) { a { color: red } } @media (min-width: 0px) { a { color: blue } }</style>')
  })

  it('leaves mails without dark rules alone', () => {
    expect(withScheme('<p>Hallo</p>', 'dark')).toBe('<p>Hallo</p>')
  })
})
