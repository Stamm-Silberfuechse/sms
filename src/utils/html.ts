// Formatted text (reports) is shown with v-html, so it is cleaned first: only the tags of the editor stay.
import DOMPurify from 'dompurify'

const ALLOWED_TAGS = ['p', 'br', 'strong', 'b', 'em', 'i', 's', 'h2', 'h3', 'ul', 'ol', 'li', 'a', 'blockquote', 'hr']

const purify = DOMPurify(window)
purify.addHook('afterSanitizeAttributes', node => {
  if (node.tagName === 'A') {
    node.setAttribute('target', '_blank')
    node.setAttribute('rel', 'noopener')
  }
})

export function safeHtml (html: string): string {
  return purify.sanitize(html, { ALLOWED_TAGS, ALLOWED_ATTR: ['href'], ALLOWED_URI_REGEXP: /^(?:https?:|mailto:)/i })
}
