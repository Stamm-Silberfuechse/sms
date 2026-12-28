// Newsletters: approve and send (permission mails.approve). Recipients from app.mail_recipient_rows().
// Mail templates (MJML): the built-in one and a preview of a template while it's being edited.
import { attachmentPath } from '../attachments.js'
import { HttpError } from '../errors.js'
import { mailBody } from '../mail.js'
import { BUILTIN_TEMPLATE, PLACEHOLDERS, renderMail, renderTemplate, templateValues } from '../templates.js'

const SAMPLE_BODY = `<h2 style="font-size:20px;line-height:1.3;margin:24px 0 12px">Pfingstlager</h2>
<p style="margin:0 0 16px">Hallo zusammen,</p>
<p style="margin:0 0 16px">so sieht eine Mail mit dieser Vorlage aus. Hier steht der Text, den ihr in der App schreibt –
mit <strong>Hervorhebungen</strong>, <a href="https://example.org" style="color:#444444">Links</a> und Listen:</p>
<ul style="margin:0 0 16px;padding-left:24px"><li style="margin:0 0 4px">Isomatte</li><li style="margin:0 0 4px">Schlafsack</li></ul>
<p style="margin:0 0 16px">Gut Pfad!</p>`

export default async function mails (app, { db, mailers, storageUrl, serviceKey, publicUrl }) {
  async function attachmentFiles (organizationId, attachments) {
    // check all paths first, so nothing is fetched when one is wrong
    const paths = (attachments ?? []).map(a => attachmentPath(organizationId, a.path))
    return Promise.all((attachments ?? []).map(async (a, i) => {
      const res = await fetch(`${storageUrl}/object/mail-attachments/${paths[i]}`, {
        headers: { authorization: `Bearer ${serviceKey}`, apikey: serviceKey },
      })
      if (!res.ok) {
        throw new HttpError(502, `Anhang „${a.name}“ konnte nicht geladen werden.`)
      }
      return { filename: a.name, content: Buffer.from(await res.arrayBuffer()), contentType: a.mime_type || undefined }
    }))
  }

  // the mail exactly as it would go out now (same rendering as sending)
  app.get('/api/mails/:id/preview', async req => {
    const row = await db.asUser(req.claims, async tx => {
      const [m] = await tx`select m.organization_id, m.template_id, m.sender, m.subject, m.body_html, m.body_plain, o.name, o.settings
                           from public.mails m join public.organizations o on o.id = m.organization_id
                           where m.id = ${req.params.id}`
      if (!m) {
        throw new HttpError(404, 'Diese Mail gibt es nicht.')
      }
      return { m, html: await mailHtml(tx, m, m) }
    })
    // whether sending would really send (shown before sending, #110)
    return { html: row.html, dry_run: (await mailers.forOrg(row.m.organization_id)).dryRun }
  })

  /** the HTML that goes out: the mail's text in its template */
  async function mailHtml (tx, m, org) {
    const color = org.settings?.branding?.primary ?? '#444444'
    const sender = (org.settings?.mail_senders ?? []).find(s => s.key === m.sender)
    try {
      return await renderMail(tx, {
        organizationId: m.organization_id, templateId: m.template_id, subject: m.subject, bodyHtml: mailBody(m, color),
        org, sender: sender?.name ?? '', app: publicUrl,
      })
    } catch (error) {
      throw new HttpError(422, error.message)
    }
  }

  // templates: the built-in one (to start an own template from) and the placeholders
  app.get('/api/mail-templates/builtin', async () => ({ mjml: BUILTIN_TEMPLATE, placeholders: PLACEHOLDERS }))

  // a template while it's being edited, filled with a sample text (or a mail's own text)
  app.post('/api/mail-templates/render', async req => {
    const { organization_id: org, mjml, subject, body_html: bodyHtml } = req.body ?? {}
    if (typeof org !== 'string' || typeof mjml !== 'string' || mjml.length > 200_000) {
      throw new HttpError(400, 'Ungültige Anfrage.')
    }
    return db.asUser(req.claims, async tx => {
      const [o] = await tx`select name, settings,
                             app.can(id, 'mails.write') or app.can(id, 'mails.approve') or app.can(id, 'org.admin') as allowed
                           from public.organizations where id = ${org}`
      if (!o?.allowed) {
        throw new HttpError(403, 'Dafür fehlt dir die Berechtigung.')
      }
      const color = o.settings?.branding?.primary ?? '#444444'
      return renderTemplate(mjml, templateValues({
        subject: typeof subject === 'string' && subject ? subject : 'Pfingstlager',
        bodyHtml: typeof bodyHtml === 'string' && bodyHtml ? mailBody({ body_html: bodyHtml }, color) : SAMPLE_BODY.replaceAll('#444444', color),
        organization: o.name, color, colorDark: o.settings?.branding?.primary_dark ?? '', logo: o.settings?.branding?.logo ?? '', app: publicUrl,
        sender: o.settings?.mail_senders?.[0]?.name ?? '',
      }))
    })
  })

  app.post('/api/mails/:id/send', async req => {
    const id = req.params.id
    // as the user: may they approve mails of this organization? (approving checks it again in the database)
    await db.asUser(req.claims, async tx => {
      const [m] = await tx`select id, organization_id, status from public.mails where id = ${id}`
      if (!m) {
        throw new HttpError(404, 'Diese Mail gibt es nicht.')
      }
      const [{ allowed }] = await tx`select app.can(${m.organization_id}, 'mails.approve') as allowed`
      if (!allowed) {
        throw new HttpError(403, 'Nur wer Mails freigeben darf, kann sie versenden.')
      }
      if (!['pending', 'approved', 'failed'].includes(m.status)) {
        throw new HttpError(409, m.status === 'sent' ? 'Diese Mail wurde schon versendet.' : 'Diese Mail ist noch nicht zur Freigabe eingereicht.')
      }
      if (m.status === 'pending') {
        await tx`update public.mails set status = 'approved' where id = ${id}`
      }
    })

    // claim it for sending; a second click while it's going out finds nothing to claim
    const claimed = await db.asService(async tx => {
      const [m] = await tx`
        update public.mails set status = 'sending', error = null
        where id = ${id} and status in ('approved', 'failed') returning *`
      if (!m) {
        return null
      }
      const [org] = await tx`select name, settings from public.organizations where id = ${m.organization_id}`
      const recipients = (await tx`select email from app.mail_recipient_rows(${id})`).map(r => r.email)
      return { m, org, recipients }
    }, req.claims.sub)
    if (!claimed) {
      throw new HttpError(409, 'Diese Mail wird gerade schon versendet.')
    }
    const { m, org, recipients } = claimed
    let mailer = mailers.fallback

    try {
      if (recipients.length === 0) {
        throw new HttpError(422, 'Diese Mail geht an niemanden.')
      }
      const sender = (org.settings?.mail_senders ?? []).find(s => s.key === m.sender)
      if (!sender) {
        throw new HttpError(422, `Unbekannte Absendeadresse „${m.sender}“.`)
      }
      const html = await db.asService(tx => mailHtml(tx, m, org))
      mailer = await mailers.forOrg(m.organization_id)
      const sent = await mailer.send({
        from: { name: sender.name, address: sender.address },
        subject: m.subject,
        text: m.body_plain,
        html,
        attachments: await attachmentFiles(m.organization_id, m.attachments),
        recipients,
      })
      await db.asService(tx => tx`
        update public.mails set status = 'sent', sent_at = now(), sent_html = ${html},
          error = ${mailer.dryRun ? `Testmodus: nicht wirklich versendet (${sent} Adressen)` : null}
        where id = ${id}`, req.claims.sub)
      req.log.info({ mail: id, recipients: sent, dryRun: mailer.dryRun }, 'newsletter sent')
      await db.logEvent(m.organization_id, req.claims.sub, 'mail.send', 'mail_delivery', m.subject,
        { recipients: sent, dry_run: mailer.dryRun }, { mail_id: id })
      return { status: 'sent', recipients: sent, dryRun: mailer.dryRun }
    } catch (error) {
      await db.asService(tx => tx`
        update public.mails set status = 'failed', error = ${error instanceof HttpError ? error.message : 'Versand fehlgeschlagen'}
        where id = ${id}`, req.claims.sub)
      await db.logEvent(m.organization_id, req.claims.sub, 'mail.failed', 'mail_delivery', m.subject,
        { error: error instanceof HttpError ? error.message : 'Versand fehlgeschlagen' }, { mail_id: id })
      throw error
    }
  })
}
