// Mail templates in MJML. A template holds placeholders like {{inhalt}}; they are filled in first,
// then MJML turns the result into mail-safe HTML (tables, inline styles). An organization picks a
// default template (public.mail_templates.is_default); without one the built-in template is used.
import mjml2html from 'mjml'

const escape = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', '\'': '&#39;' })[c])

/** placeholders a template can use; "inhalt" is HTML, everything else is text */
export const PLACEHOLDERS = [
  { key: 'inhalt', label: 'Der Text der Mail (HTML)' },
  { key: 'betreff', label: 'Betreff' },
  { key: 'organisation', label: 'Name der Organisation' },
  { key: 'farbe', label: 'Hauptfarbe der Organisation, z. B. #8d1d23' },
  { key: 'farbe_dunkel', label: 'Hauptfarbe im dunklen Modus, z. B. #cc666b (für Links und Akzente auf dunklem Grund)' },
  { key: 'logo', label: 'Adresse des Logos (leer, wenn keins gesetzt ist)' },
  { key: 'app', label: 'Adresse der App' },
  { key: 'absender', label: 'Name der Absendeadresse' },
  { key: 'datum', label: 'Heutiges Datum' },
  { key: 'jahr', label: 'Aktuelles Jahr' },
]

// light by default; mail apps in dark mode (Apple Mail, iOS, Outlook) use the dark rules below, the others show it light (#114).
// Inline colors (MJML attributes, links in the text) win over a stylesheet, so the dark rules need !important;
// [data-ogsc]/[data-ogsb] are Outlook.com's dark mode, which rewrites colors itself.
export const BUILTIN_TEMPLATE = `<mjml>
  <mj-head>
    <mj-title>{{betreff}}</mj-title>
    <mj-raw>
      <meta name="color-scheme" content="light dark">
      <meta name="supported-color-schemes" content="light dark">
    </mj-raw>
    <mj-attributes>
      <mj-all font-family="Roboto, Helvetica, Arial, sans-serif" />
      <mj-text font-size="15px" line-height="1.5" color="#222222" padding="0" />
    </mj-attributes>
    <mj-style>
      :root { color-scheme: light dark; supported-color-schemes: light dark; }
      @media (prefers-color-scheme: dark) {
        body, .sms-page, .sms-page > div { background: #121212 !important; background-color: #121212 !important; }
        .sms-card, .sms-card > table { background: #1e1e1e !important; background-color: #1e1e1e !important; }
        .sms-card div, .sms-card p, .sms-card li, .sms-card h2, .sms-card h3, .sms-card strong { color: #e6e6e6 !important; }
        .sms-card blockquote { color: #b0b0b0 !important; border-color: #555555 !important; }
        .sms-card a { color: {{farbe_dunkel}} !important; }
        .sms-footer div { color: #9e9e9e !important; }
      }
      [data-ogsb] .sms-card, [data-ogsb] .sms-card > table { background-color: #1e1e1e !important; }
      [data-ogsc] .sms-card div, [data-ogsc] .sms-card p, [data-ogsc] .sms-card li { color: #e6e6e6 !important; }
      [data-ogsc] .sms-card a { color: {{farbe_dunkel}} !important; }
    </mj-style>
  </mj-head>
  <mj-body background-color="#f2f2f2" css-class="sms-page">
    <mj-wrapper padding="24px 12px">
      <mj-section background-color="{{farbe}}" border-radius="8px 8px 0 0" padding="16px 24px">
        <mj-column>
          <mj-text color="#ffffff" font-size="18px" font-weight="bold">{{organisation}}</mj-text>
        </mj-column>
      </mj-section>
      <mj-section background-color="#ffffff" border-radius="0 0 8px 8px" css-class="sms-card" padding="24px">
        <mj-column>
          <mj-text>{{inhalt}}</mj-text>
        </mj-column>
      </mj-section>
      <mj-section css-class="sms-footer" padding="16px 24px 0">
        <mj-column>
          <mj-text align="center" color="#777777" font-size="12px">{{organisation}} · {{jahr}}</mj-text>
        </mj-column>
      </mj-section>
    </mj-wrapper>
  </mj-body>
</mjml>
`

/** the values of the placeholders for one mail */
export function templateValues ({ subject = '', bodyHtml = '', organization = '', color = '#444444', colorDark = '', logo = '', app = '', sender = '', now = new Date() }) {
  return {
    inhalt: bodyHtml,
    betreff: subject,
    organisation: organization,
    farbe: color,
    farbe_dunkel: colorDark || color,
    logo,
    app,
    absender: sender,
    datum: new Intl.DateTimeFormat('de-DE', { dateStyle: 'long', timeZone: 'Europe/Berlin' }).format(now),
    jahr: String(now.getFullYear()),
  }
}

/** fills in {{placeholders}}; unknown ones stay as they are, so a typo is visible in the preview */
export function fillPlaceholders (mjml, values) {
  return mjml.replace(/\{\{\s*([a-zäöüß_]+)\s*\}\}/gi, (match, name) => {
    const key = name.toLowerCase()
    if (!(key in values)) {
      return match
    }
    return key === 'inhalt' ? values[key] : escape(values[key])
  })
}

/** MJML -> HTML; errors are listed (line, message) instead of thrown, for the editor */
export async function renderTemplate (mjml, values) {
  try {
    const result = await mjml2html(fillPlaceholders(mjml, values), { validationLevel: 'soft', keepComments: false })
    return { html: result.html, errors: result.errors.map(e => ({ line: e.line, message: e.message })) }
  } catch (error) {
    return { html: '', errors: [{ line: null, message: error.message }] }
  }
}

/** the template a mail uses: its own, else the organization's default, else the built-in one */
export async function templateFor (tx, organizationId, templateId = null) {
  const [row] = await tx`
    select mjml from public.mail_templates
    where organization_id = ${organizationId} and (id = ${templateId} or (${templateId}::uuid is null and is_default))
    limit 1`
  return row?.mjml ?? BUILTIN_TEMPLATE
}

/** a whole mail around some HTML, with the organization's look */
export async function renderMail (tx, { organizationId, templateId = null, subject, bodyHtml, org, sender = '', app = '' }) {
  const mjml = await templateFor(tx, organizationId, templateId)
  const branding = org.settings?.branding ?? {}
  const { html, errors } = await renderTemplate(mjml, templateValues({
    subject, bodyHtml, organization: org.name, color: branding.primary ?? '#444444', colorDark: branding.primary_dark ?? '', logo: branding.logo ?? '', app, sender,
  }))
  if (!html) {
    throw new Error(`Die Mailvorlage lässt sich nicht verarbeiten: ${errors[0]?.message ?? 'unbekannter Fehler'}`)
  }
  return html
}
