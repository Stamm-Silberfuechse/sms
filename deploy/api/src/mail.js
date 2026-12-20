// Newsletters: rendering and sending. Recipients always go in BCC (nobody sees the other
// addresses); "To" is the sender address itself. Large lists go out in batches.
import nodemailer from 'nodemailer'
import sanitizeHtml from 'sanitize-html'

const escape = s => s.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', '\'': '&#39;' })[c])

/** plain text -> simple HTML: paragraphs, line breaks, clickable links */
export function textToHtml (text) {
  return text.trim().split(/\n{2,}/).map(p => {
    const html = escape(p).replace(/\n/g, '<br>').replace(/(https?:\/\/[^\s<]+[^\s<.,;:!?)])/g, '<a href="$1">$1</a>')
    return `<p style="margin:0 0 16px">${html}</p>`
  }).join('\n')
}

/**
 * rich text from the editor -> mail-safe HTML: only the elements the editor produces, links with
 * http(s)/mailto, inline styles because many mail programs ignore style sheets
 */
export function richTextToHtml (html, color = '#444444') {
  const styles = {
    p: 'margin:0 0 16px',
    h2: 'font-size:20px;line-height:1.3;margin:24px 0 12px',
    h3: 'font-size:17px;line-height:1.3;margin:20px 0 8px',
    ul: 'margin:0 0 16px;padding-left:24px',
    ol: 'margin:0 0 16px;padding-left:24px',
    li: 'margin:0 0 4px',
    blockquote: 'margin:0 0 16px;padding-left:12px;border-left:3px solid #ccc;color:#555',
    a: `color:${color}`,
  }
  return sanitizeHtml(html, {
    allowedTags: ['p', 'br', 'strong', 'b', 'em', 'i', 's', 'h2', 'h3', 'ul', 'ol', 'li', 'a', 'blockquote', 'hr'],
    // style only on the tags we style ourselves (transformTags overwrites whatever came in)
    allowedAttributes: {
      ...Object.fromEntries(Object.keys(styles).map(tag => [tag, ['style']])),
      a: ['href', 'style', 'target', 'rel'],
    },
    allowedSchemes: ['http', 'https', 'mailto'],
    transformTags: Object.fromEntries(Object.entries(styles).map(([tag, style]) => [tag, (tagName, attribs) => ({
      tagName, attribs: { ...attribs, style, ...(tag === 'a' ? { target: '_blank', rel: 'noopener' } : {}) },
    })])),
  })
}

/** the content of a mail: the editor's rich text, or (older mails) plain text */
export function mailBody (mail, color) {
  return mail.body_html?.trim() && !mail.body_html.trim().startsWith('<!doctype')
    ? richTextToHtml(mail.body_html, color)
    : textToHtml(mail.body_plain || '')
}

/** security: tls (implicit, port 465), starttls (587), none; without it the port decides */
export function transportOptions ({ host, port, user, password, security }) {
  const mode = security ?? (port === 465 ? 'tls' : 'starttls')
  return {
    host, port, secure: mode === 'tls', requireTLS: mode === 'starttls', ignoreTLS: mode === 'none',
    ...(user ? { auth: { user, pass: password } } : {}),
    connectionTimeout: 15_000, greetingTimeout: 15_000,
  }
}

export function createMailer ({ host, port, user, password, dryRun, security, replyTo }) {
  const transport = dryRun || !host
    ? null
    : nodemailer.createTransport(transportOptions({ host, port, user, password, security }))

  return {
    dryRun: !transport,
    /** checks the SMTP login without sending anything */
    async verify () {
      return transport ? transport.verify() : false
    },
    /** a single personal message (e.g. an invitation) */
    async sendOne ({ from, to, subject, text, html }) {
      if (transport) {
        await transport.sendMail({ from, to, subject, text, html, ...(replyTo ? { replyTo } : {}) })
      }
    },
    /** sends one message per batch; returns the number of recipients */
    async send ({ from, subject, text, html, attachments, recipients, batchSize = 50 }) {
      if (!transport) {
        return recipients.length
      }
      for (let i = 0; i < recipients.length; i += batchSize) {
        await transport.sendMail({
          from, to: from, bcc: recipients.slice(i, i + batchSize), subject, text, html, attachments, ...(replyTo ? { replyTo } : {}),
        })
      }
      return recipients.length
    },
  }
}
