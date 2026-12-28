// Imprint and privacy notice of an installation (#96). docs/impressum.html and docs/datenschutz.html are templates without the data
// of any particular group: every <span class="ph" data-legal="KEY">[label]</span> is filled with the value the administration entered
// under Verwaltung → Datenschutz (organizations.settings.legal; the contact person comes from settings.privacy.contact), HTML-escaped.
// Without a value the yellow placeholder stays, so a missing detail is visible; `data-optional` placeholders vanish with their <br>;
// <ul data-legal-list="KEY"> becomes one point per line of the value. The template's comments (notes for maintainers) are left out.
import fs from 'node:fs'

export const LEGAL_PAGES = ['impressum.html', 'datenschutz.html']

// what the administration enters (the app's form has the same keys)
export const LEGAL_FIELDS = [
  'holder', 'federation', 'representative', 'board', 'street', 'city', 'legal_form', 'email', 'contact_other', 'register', 'responsible',
  'hosting', 'hosting_location', 'mail_provider', 'mail_location', 'backup_provider', 'backup_location',
]

const ESCAPES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', '\'': '&#39;' }
const escapeHtml = text => text.replace(/[&<>"']/g, c => ESCAPES[c])
const text = value => (typeof value === 'string' || typeof value === 'number' ? String(value).trim() : '')

/** the template with the values filled in */
export function renderLegal (template, values) {
  return template
    .replace(/<!--[\s\S]*?-->\n?/g, '')
    .replace(/<span class="ph" data-legal="(\w+)"( data-optional)?>[^<]*<\/span>(<br>)?/g, (whole, key, optional, br) => {
      const value = text(values[key])
      if (!value) {
        return optional ? '' : whole
      }
      return escapeHtml(value) + (br ?? '')
    })
    .replace(/<ul data-legal-list="(\w+)">[\s\S]*?<\/ul>/g, (whole, key) => {
      const lines = text(values[key]).split('\n').map(l => l.trim()).filter(Boolean)
      return lines.length > 0 ? `<ul>\n${lines.map(l => `      <li>${escapeHtml(l)}</li>`).join('\n')}\n    </ul>` : whole
    })
}

/** how many placeholders a rendered page still shows */
export const placeholdersLeft = html => (html.match(/class="ph"/g) ?? []).length

function host (url) {
  try {
    return url ? new URL(url).host : ''
  } catch {
    return ''
  }
}

/**
 * the values of one organization: what was entered, the contact person for data protection, and the addresses of this installation
 * @param {object} settings organizations.settings
 * @param {{ appUrl?: string, authUrl?: string, docsUrl?: string }} urls
 */
export function legalValues (settings, { appUrl, authUrl, docsUrl } = {}) {
  const entered = settings?.legal ?? {}
  const values = Object.fromEntries(LEGAL_FIELDS.map(key => [key, text(entered[key])]))
  // § 18 MStV: without an own entry the person who represents the group
  values.responsible ||= values.representative
  values.privacy_contact = text(settings?.privacy?.contact)
  values.app_host = host(appUrl)
  values.auth_host = host(authUrl)
  values.docs_host = host(docsUrl)
  return values
}

/** the two templates: next to the code in the image (/app/legal, see the Dockerfile), else from the repository's docs/ */
export function loadLegalTemplates (dirs = [new URL('../legal/', import.meta.url), new URL('../../../docs/', import.meta.url)]) {
  for (const dir of dirs) {
    const base = dir instanceof URL ? dir : new URL(`file://${dir.replace(/\/?$/, '/')}`)
    if (LEGAL_PAGES.every(page => fs.existsSync(new URL(page, base)))) {
      return Object.fromEntries(LEGAL_PAGES.map(page => [page, fs.readFileSync(new URL(page, base), 'utf8')]))
    }
  }
  return null
}
