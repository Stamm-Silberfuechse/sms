// A mail preview in light or dark, whatever the device prefers (#114). Mail apps pick a template's dark rules by
// `prefers-color-scheme`, which an iframe takes from the device, not from the page; so the preview rewrites those media
// queries to ones that always or never match.
export type MailScheme = 'light' | 'dark'

const ALWAYS = '(min-width: 0px)'
const NEVER = '(max-width: 0px)'

export function withScheme (html: string, scheme: MailScheme): string {
  return html.replace(/\(\s*prefers-color-scheme\s*:\s*(dark|light)\s*\)/gi, (_, wanted: string) => wanted.toLowerCase() === scheme ? ALWAYS : NEVER)
}
