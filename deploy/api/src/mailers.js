// The mailer of an organization: its own SMTP server (mail_settings, Verwaltung → Organisation → Mail), or the
// server's fallback from .env (SMTP_*, MAIL_DRY_RUN) while it has none. Settings without a server count as none (only
// their reply-to address is kept), so a form saved without a server never silences all mail (#110). Rebuilt when they change.
import { createMailer } from './mail.js'
import { smtpPlace } from './secrets.js'

export function createMailers ({ db, secrets, fallback }) {
  const base = createMailer(fallback)
  const cache = new Map()

  async function settingsOf (org) {
    const [row] = await db.asService(tx => tx`select * from public.mail_settings where organization_id = ${org}`)
    return row ?? null
  }

  /** a mailer for stored settings (also for testing them before saving) */
  function fromSettings (row, password) {
    return createMailer({
      host: row.host, port: row.port, security: row.security, user: row.username, password: password ?? '',
      dryRun: row.dry_run || !row.host, replyTo: row.reply_to || undefined,
    })
  }

  return {
    fallback: base,
    settingsOf,
    fromSettings,
    async forOrg (org) {
      const row = org ? await settingsOf(org) : null
      if (!row) {
        return base
      }
      const stamp = String(row.updated_at)
      const hit = cache.get(org)
      if (hit?.stamp === stamp) {
        return hit.mailer
      }
      const mailer = row.host
        ? fromSettings(row, secrets.decrypt(row.password_enc, smtpPlace(org)))
        : createMailer({ ...fallback, replyTo: row.reply_to || fallback.replyTo })
      cache.set(org, { stamp, mailer })
      return mailer
    },
  }
}
