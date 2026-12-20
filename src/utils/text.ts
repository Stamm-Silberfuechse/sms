// Plain text from people (feed posts) to safe HTML: everything is escaped first, then line breaks and links added.

const escape = (s: string) => s.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', '\'': '&#39;' })[c]!)

export function linkify (text: string): string {
  return escape(text)
    .replace(/(https?:\/\/[^\s<]+[^\s<.,;:!?)])/g, '<a href="$1" rel="noopener" target="_blank">$1</a>')
    .replace(/\n/g, '<br>')
}
