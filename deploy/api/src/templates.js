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
  { key: 'logo', label: 'Adresse des Logos (leer, wenn keins gesetzt ist)' },
  { key: 'app', label: 'Adresse der App' },
  { key: 'absender', label: 'Name der Absendeadresse' },
  { key: 'datum', label: 'Heutiges Datum' },
  { key: 'jahr', label: 'Aktuelles Jahr' },
]

export const BUILTIN_TEMPLATE = `<mjml>
  <mj-head>
    <mj-title>{{betreff}}</mj-title>
    <mj-attributes>
      <mj-all font-family="Roboto, Helvetica, Arial, sans-serif" />
      <mj-text font-size="15px" line-height="1.5" color="#222222" padding="0" />
    </mj-attributes>
  </mj-head>
  <mj-body background-color="#f2f2f2">
    <mj-wrapper padding="24px 12px">
      <mj-section background-color="{{farbe}}" border-radius="8px 8px 0 0" padding="16px 24px">
        <mj-column>
          <mj-text color="#ffffff" font-size="18px" font-weight="bold">{{organisation}}</mj-text>
        </mj-column>
      </mj-section>
      <mj-section background-color="#ffffff" border-radius="0 0 8px 8px" padding="24px">
        <mj-column>
          <mj-text>{{inhalt}}</mj-text>
        </mj-column>
      </mj-section>
      <mj-section padding="16px 24px 0">
        <mj-column>
          <mj-text align="center" color="#777777" font-size="12px">{{organisation}} · {{jahr}}</mj-text>
        </mj-column>
      </mj-section>
    </mj-wrapper>
  </mj-body>
</mjml>
`

/** the values of the placeholders for one mail */
export function templateValues ({ subject = '', bodyHtml = '', organization = '', color = '#444444', logo = '', app = '', sender = '', now = new Date() }) {
  return {
    inhalt: bodyHtml,
    betreff: subject,
    organisation: organization,
    farbe: color,
    logo,
    app,
    absender: sender,
    datum: new Intl.DateTimeFormat('de-DE', { dateStyle: 'long', timeZone: 'Europe/Berlin' }).format(now),
    jahr: String(now.getFullYear()),
  }
}

/** fills in {{placeholders}}; unknown ones stay as they are, so a typo is visible in the preview */
export function fillPlaceholders (mjml, values) {
  return mjml.replace(/\{\{\s*([a-zäöüß]+)\s*\}\}/gi, (match, name) => {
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
    subject, bodyHtml, organization: org.name, color: branding.primary ?? '#444444', logo: branding.logo ?? '', app, sender,
  }))
  if (!html) {
    throw new Error(`Die Mailvorlage lässt sich nicht verarbeiten: ${errors[0]?.message ?? 'unbekannter Fehler'}`)
  }
  return html
}
