// The organization's mail server, for org.admin (Verwaltung → Organisation → Mail):
//   GET  /api/admin/mail-settings?org=          the settings, without the password (only whether one is stored)
//   PUT  /api/admin/mail-settings               save; password: omitted = keep, '' = remove
//   POST /api/admin/mail-settings/test          check the login (and with send: true a test mail to oneself)
import { HttpError, requirePermission } from '../errors.js'
import { textToHtml } from '../mail.js'
import { smtpPlace } from '../secrets.js'

const EMAIL = /^[^@\s]+@[^\s@][^\s.@]*\.[^\s@]+$/
const HOST = /^[a-z0-9.-]{1,253}$/i

export default async function mailSettings (app, { db, mailers, secrets, fallback }) {
  const allowed = (req, org) => requirePermission(db, req.claims, org, 'org.admin')

  function view (row) {
    return row
      ? {
          configured: true, host: row.host, port: row.port, security: row.security, username: row.username,
          has_password: Boolean(row.password_enc), password_readable: !row.password_enc || secrets.decrypt(row.password_enc, smtpPlace(row.organization_id)) !== null,
          dry_run: row.dry_run, reply_to: row.reply_to, updated_at: row.updated_at,
        }
      : { configured: false, host: '', port: 587, security: 'starttls', username: '', has_password: false, password_readable: true, dry_run: true, reply_to: '' }
  }

  app.get('/api/admin/mail-settings', async req => {
    const org = req.query.org
    await allowed(req, org)
    const row = await mailers.settingsOf(org)
    const fb = { host: fallback.host || '', dry_run: fallback.dryRun || !fallback.host }
    // how mail actually goes out now: settings without a server use the fallback (same rule as mailers.forOrg, #110)
    const delivery = row?.host ? { own: true, host: row.host, dry_run: row.dry_run } : { own: false, ...fb }
    return { ...view(row), fallback: fb, delivery, can_store_password: secrets.configured }
  })

  app.put('/api/admin/mail-settings', async req => {
    const b = req.body ?? {}
    const org = b.org
    await allowed(req, org)
    const host = String(b.host ?? '').trim()
    const port = Number(b.port ?? 587)
    const security = ['starttls', 'tls', 'none'].includes(b.security) ? b.security : 'starttls'
    const username = String(b.username ?? '').trim()
    const replyTo = String(b.reply_to ?? '').trim()
    if (host && !HOST.test(host)) {
      throw new HttpError(400, 'Der Server-Name ist ungültig.')
    }
    if (!Number.isInteger(port) || port < 1 || port > 65_535) {
      throw new HttpError(400, 'Der Port muss zwischen 1 und 65535 liegen.')
    }
    if (replyTo && !EMAIL.test(replyTo)) {
      throw new HttpError(400, 'Die Antwortadresse ist keine gültige E-Mail-Adresse.')
    }
    const before = await mailers.settingsOf(org)
    let passwordEnc = before?.password_enc ?? null
    if (typeof b.password === 'string') {
      if (b.password && !secrets.configured) {
        throw new HttpError(503, 'Passwörter können nicht gespeichert werden: SETTINGS_KEY fehlt auf dem Server.')
      }
      passwordEnc = b.password ? secrets.encrypt(b.password, smtpPlace(org)) : null
    }
    const dryRun = b.dry_run !== false
    await db.asService(tx => tx`
      insert into public.mail_settings (organization_id, host, port, security, username, password_enc, dry_run, reply_to, updated_at, updated_by)
      values (${org}, ${host}, ${port}, ${security}, ${username}, ${passwordEnc}, ${dryRun}, ${replyTo}, now(), ${req.claims.sub})
      on conflict (organization_id) do update set host = excluded.host, port = excluded.port, security = excluded.security,
        username = excluded.username, password_enc = excluded.password_enc, dry_run = excluded.dry_run, reply_to = excluded.reply_to,
        updated_at = now(), updated_by = excluded.updated_by`)
    // the log names what changed, never the password
    const changes = {}
    for (const [key, value] of Object.entries({ host, port, security, username, dry_run: dryRun, reply_to: replyTo })) {
      if (before?.[key] !== value) {
        changes[key] = { old: before?.[key] ?? null, new: value }
      }
    }
    if (typeof b.password === 'string' && (before?.password_enc ?? null) !== passwordEnc) {
      changes.password = { old: before?.password_enc ? 'gesetzt' : null, new: b.password ? 'neu gesetzt' : 'entfernt' }
    }
    await db.logEvent(org, req.claims.sub, 'update', 'mail_settings', 'Mailserver', changes)
    req.log.info({ org, by: req.claims.sub, fields: Object.keys(changes) }, 'mail settings saved')
    return view(await mailers.settingsOf(org))
  })

  app.post('/api/admin/mail-settings/test', async req => {
    const org = req.body?.org
    await allowed(req, org)
    const row = await mailers.settingsOf(org)
    if (!row?.host) {
      throw new HttpError(422, 'Erst einen Server eintragen und speichern.')
    }
    const password = secrets.decrypt(row.password_enc, smtpPlace(org))
    if (row.password_enc && password === null) {
      throw new HttpError(422, 'Das gespeicherte Passwort lässt sich nicht lesen (SETTINGS_KEY geändert?). Bitte neu eingeben.')
    }
    // the test uses the stored server even in test mode
    const mailer = mailers.fromSettings({ ...row, dry_run: false }, password)
    try {
      await mailer.verify()
    } catch (error) {
      return { ok: false, error: `Anmeldung am Server fehlgeschlagen: ${error.message}` }
    }
    if (!req.body?.send) {
      return { ok: true }
    }
    const [me] = await db.asService(tx => tx`select email, name from public.accounts where id = ${req.claims.sub}`)
    const [o] = await db.asService(tx => tx`select name, settings from public.organizations where id = ${org}`)
    const sender = (o?.settings?.mail_senders ?? [])[0]
    if (!me?.email || !sender) {
      return { ok: true, sent: false, error: sender ? 'Dein Login hat keine E-Mail-Adresse.' : 'Keine Absendeadresse eingetragen.' }
    }
    const text = `Hallo ${me.name || ''},\n\ndiese Testmail kommt über ${row.host}:${row.port}. Der Versand funktioniert.\n\nGut Pfad!`
    try {
      await mailer.sendOne({ from: { name: sender.name, address: sender.address }, to: me.email, subject: 'Testmail', text, html: textToHtml(text) })
    } catch (error) {
      return { ok: false, error: `Versand fehlgeschlagen: ${error.message}` }
    }
    return { ok: true, sent: true, to: me.email }
  })
}
