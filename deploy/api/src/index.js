// sms-api: the platform's server-side tasks, behind /api on the app's own origin.
//   GET  /api/mails/:id/preview          the mail as it would be sent (whoever may read the mail)
//   POST /api/mails/:id/send            approve and send a newsletter (mails.approve)
//   GET  /api/admin/logins?org=          logins of an organization with roles, open invitations
//   POST /api/admin/roles                give or take a role (org.admin)
//   GET/POST/DELETE /api/admin/persons/:id/login   link a login, invite, unlink (persons.write)
//   POST /api/account/sessions/end      sign out on all devices (Mein Konto)
//   /api/account/security, /api/public/flows   Authentik's flows in the app's design (routes/flows.js)
//   POST /api/admin/storage/cleanup      remove orphaned files (org.admin)
//   GET  /api/public/galleries/:slug     published gallery, public photos only (no login)
//   GET/POST /api/public/registrations/:slug   event registration form (no login; signed-in parents may pick members)
//   GET  /api/geo/search?q=            address and place suggestions (OpenStreetMap)
//   GET  /api/mail-templates/builtin, POST /api/mail-templates/render   MJML templates
//   GET  /api/push/key, POST /api/push/test   Web Push (VAPID public key, test to own devices)
//   GET  /api/version                    versions of server and database (org.admin)
//   /api/sensitive/*, /api/privacy/*      health and bank data (encrypted, see vault.js), data exports (Art. 15)
//   GET  /api/website/v1/*                data for building the static website, with an API token (routes/website.js)
//   POST /api/offline/events/:id/bundle   Fahrtenmappe for the direct leaders of an event (routes/offline.js)
//   GET  /api/public/tiles/:z/:x/:y.png  map tiles without handing visitors' addresses to OpenStreetMap
//   GET  /api/videos/:id/frame, POST /api/videos/:id/poster   frames of a video and its cover, cut by ffmpeg (routes/videos.js)
//   GET  /api/health
import Fastify from 'fastify'
import { createVerifier } from './auth.js'
import { createAuthentik } from './authentik.js'
import { createCalendarSync } from './calendar-sync.js'
import { createDb } from './db.js'
import { HttpError } from './errors.js'
import { createFlows } from './flows.js'
import { createGateway } from './gateway.js'
import { loggerOptions } from './logging.js'
import { createMailers } from './mailers.js'
import { createMfa } from './mfa.js'
import { createPush, listenForNotifications, notifyRegistrations } from './push.js'
import account from './routes/account.js'
import admin from './routes/admin.js'
import announcements from './routes/announcements.js'
import bankImport from './routes/bank-import.js'
import claims from './routes/claims.js'
import docsRoutes from './routes/docs.js'
import documents from './routes/documents.js'
import finance from './routes/finance.js'
import flowRoutes from './routes/flows.js'
import geo from './routes/geo.js'
import googleCalendar from './routes/googlecalendar.js'
import hooks from './routes/hooks.js'
import ledgerExport from './routes/ledger-export.js'
import ledgerReport from './routes/ledger-report.js'
import mails from './routes/mails.js'
import mailSettings from './routes/mailsettings.js'
import offline from './routes/offline.js'
import publicRoutes from './routes/public.js'
import receipts from './routes/receipts.js'
import registrations from './routes/registrations.js'
import sensitive from './routes/sensitive.js'
import statements from './routes/statements.js'
import storageRoutes from './routes/storage.js'
import tickets from './routes/tickets.js'
import videos from './routes/videos.js'
import website from './routes/website.js'
import { createSecrets } from './secrets.js'
import { cleanupStorage } from './storage-cleanup.js'
import { createStorageTarget } from './storage-target.js'
import { createVault } from './vault.js'
import { serverVersion } from './version.js'

const env = process.env
function required (name) {
  return env[name] ?? (() => {
    throw new Error(`${name} is missing`)
  })()
}

const verify = createVerifier({ issuer: required('OIDC_ISSUER'), clientId: env.OIDC_CLIENT_ID ?? 'sms' })
const db = createDb(required('DATABASE_URL'))
// mail: per organization (mail_settings), the SMTP settings of .env as the fallback
// a login name without a password is incomplete (the beta enters its password in the app): test mode, not failing sends (#110)
const fallbackMail = {
  host: env.SMTP_HOST, port: Number(env.SMTP_PORT ?? 587), user: env.SMTP_USER, password: env.SMTP_PASSWORD,
  dryRun: env.MAIL_DRY_RUN === 'true' || Boolean(env.SMTP_USER && !env.SMTP_PASSWORD),
}
const secrets = createSecrets(env.SETTINGS_KEY)
// health and bank data: without the key nothing sensitive can be read or stored
const vault = createVault({ key: env.DATA_KEY, oldKeys: env.DATA_KEY_OLD })
// health and bank data of others only after a sign-in with a second factor (#117)
const mfa = createMfa({ required: env.REQUIRE_MFA !== 'false' })
const mailers = createMailers({ db, secrets, fallback: fallbackMail })
const mailer = mailers.fallback
const storageUrl = env.STORAGE_URL ?? 'http://storage:5000'
const serviceKey = required('SERVICE_ROLE_KEY')
const authentik = createAuthentik({
  url: env.AUTHENTIK_URL ?? '', token: env.AUTHENTIK_API_TOKEN ?? '', invitationFlow: env.AUTHENTIK_INVITATION_FLOW || undefined,
  appUrl: (env.PUBLIC_URL ?? '').replace(/\/$/, ''),
})
const pendingGroupName = env.AUTHENTIK_PENDING_GROUP || 'Pending Approval'
const flows = createFlows({
  url: env.AUTHENTIK_URL ?? '', invitationFlow: env.AUTHENTIK_INVITATION_FLOW || 'sms-invitation',
  registrationFlow: env.AUTHENTIK_REGISTRATION_FLOW || 'enrollment-approval',
})

const app = Fastify({ logger: loggerOptions(env.LOG_LEVEL ?? 'info'), trustProxy: true })

// every /api route except health needs a valid Authentik token
app.addHook('onRequest', async (req, reply) => {
  // /api/website/* checks its own API token (routes/website.js)
  if (req.url === '/api/health' || req.url.startsWith('/api/public/') || req.url.startsWith('/api/website/')) {
    return
  }
  req.claims = await verify(req.headers.authorization)
  if (!req.claims) {
    return reply.code(401).send({ error: 'Bitte melde dich an.' })
  }
  // "Rollentausch": an administrator looks at the app as another role. The database believes the claim only for a real
  // administrator (app.view_as_key()); an invalid value is dropped here.
  const viewAs = req.headers['x-sms-view-as']
  if (typeof viewAs === 'string' && /^[\w-]{1,64}$/.test(viewAs)) {
    req.claims = { ...req.claims, view_as: viewAs }
  }
})

app.get('/api/health', async () => ({ ok: true, mail: mailer.dryRun ? 'dry-run' : 'smtp' }))

// what runs: the server's version and the database's last migration (administration only)
app.get('/api/version', async req => {
  const [{ admin }] = await db.asUser(req.claims, tx => tx`
    select app.is_platform_admin() or exists (select 1 from public.organizations o where app.can(o.id, 'org.admin')) as admin`)
  if (!admin) {
    throw new HttpError(403, 'Nur für die Verwaltung.')
  }
  const [last] = await db.asService(tx => tx`
    select name, applied_at, (select count(*)::int from app.schema_migrations) as count
    from app.schema_migrations order by name desc limit 1`)
  return { server: serverVersion, database: last ? { migration: last.name, applied_at: last.applied_at, count: last.count } : null }
})

app.setErrorHandler((error, req, reply) => {
  if (error instanceof HttpError) {
    return reply.code(error.status).send(error.reason ? { error: error.message, code: error.reason } : { error: error.message })
  }
  // permission errors from the database carry German messages
  if (error.code === '42501') {
    return reply.code(403).send({ error: error.message.includes('permission denied') ? 'Dafür fehlt dir die Berechtigung.' : error.message })
  }
  // fastify's own errors for malformed requests (bad JSON, ...) are client errors
  if (error.statusCode && error.statusCode < 500) {
    return reply.code(error.statusCode).send({ error: 'Ungültige Anfrage.' })
  }
  req.log.error(error)
  return reply.code(500).send({ error: 'Das hat nicht geklappt. Bitte versuch es noch einmal.' })
})

const publicUrl = required('PUBLIC_URL').replace(/\/$/, '')
// notifications: the center, then push and mail as each login chose (Mein Konto)
const push = createPush({ publicKey: env.VAPID_PUBLIC_KEY, privateKey: env.VAPID_PRIVATE_KEY, subject: env.VAPID_SUBJECT, db, log: app.log, mailers, publicUrl })

// Web Push: the public key for subscribing, and a test message to one's own devices
app.get('/api/push/key', async () => ({ key: push.enabled ? push.publicKey : null }))
app.post('/api/push/test', async req => {
  const sent = await push.sendToAccounts([req.claims.sub], { title: 'Test', body: 'Benachrichtigungen funktionieren.', url: '/einstellungen', topic: 'test' })
  return { sent }
})

await app.register(mails, { db, mailers, storageUrl, serviceKey, publicUrl })
// Storage behind the gateway (storage-gateway.sh): where the files live is chosen in the app (Verwaltung → Organisation → Speicher)
const gatewayEnabled = env.STORAGE_BACKEND === 's3' && Boolean(env.GATEWAY_URL)
const storageTarget = gatewayEnabled
  ? createStorageTarget({
      db, secrets, log: app.log, allowPrivate: env.STORAGE_ALLOW_PRIVATE_TARGETS === 'true', serveKey: required('GATEWAY_S3_KEY'), serveSecret: required('GATEWAY_S3_SECRET'),
      gateway: createGateway({ url: env.GATEWAY_URL, user: required('GATEWAY_RC_USER'), pass: required('GATEWAY_RC_PASS') }),
    })
  : null
const storageBackend = async () => (gatewayEnabled ? ((await storageTarget.currentKind()) ?? 'local') : 'file')
await app.register(account, { authentik, db })
await app.register(flowRoutes, { authentik, flows })
await app.register(admin, { db, mailers, authentik, accessGroup: env.AUTHENTIK_ACCESS_GROUP ?? '', pendingGroupName, storageUrl, serviceKey, storageBackend })
await app.register(storageRoutes, { db, target: storageTarget, enabled: gatewayEnabled })
await app.register(mailSettings, { db, mailers, secrets, fallback: fallbackMail })
// the copy of the calendars into Google Calendar (#8)
const calendarSync = createCalendarSync({ db, secrets, appUrl: publicUrl, log: app.log })
await app.register(googleCalendar, { db, secrets, appUrl: publicUrl, sync: calendarSync })
await app.register(finance, { db, vault, mfa })
await app.register(announcements, { db, push })
await app.register(tickets, { db, push })
await app.register(website, { db })
await app.register(hooks, { db, push, mailers, authentik, publicUrl, log: app.log })
await app.register(geo, { geocoderUrl: env.GEOCODER_URL || undefined, userAgent: `SMS member platform (${publicUrl})` })
await app.register(publicRoutes, { db, storageUrl, serviceKey, publicUrl, authUrl: env.OIDC_ISSUER, docsUrl: env.DOCS_PUBLISH_URL || undefined })
await app.register(docsRoutes, { db, publicUrl, authUrl: env.OIDC_ISSUER, docsUrl: env.DOCS_PUBLISH_URL || undefined })
await app.register(videos, { db, storageUrl, serviceKey })
await app.register(registrations, { db, mailers, verify, vault, publicUrl, storageUrl, serviceKey })
await app.register(sensitive, { db, vault, authentik, mfa })
await app.register(offline, { db, vault, storageUrl, serviceKey, mfa })
await app.register(documents, { db, vault, storageUrl, serviceKey })
await app.register(receipts, { db, vault, storageUrl, serviceKey })
await app.register(claims, { db, vault, mfa })
await app.register(statements, { db, vault, storageUrl, serviceKey })
await app.register(bankImport, { db, vault, mfa })
await app.register(ledgerExport, { db, vault, storageUrl, serviceKey })
await app.register(ledgerReport, { db, vault, storageUrl, serviceKey })

const port = Number(env.PORT ?? 3000)
await app.listen({ host: '0.0.0.0', port })
if (gatewayEnabled) {
  // the gateway forgets what it serves when it restarts: look after it from now on
  const keepServing = () => storageTarget.ensureServing().catch(error => app.log.warn({ err: error.message }, 'storage gateway not serving'))
  keepServing()
  setInterval(keepServing, 60_000).unref()
}
await listenForNotifications({ db, push, authentik, mailers, publicUrl, log: app.log })
await calendarSync.start()
if (!vault.configured) {
  app.log.error('DATA_KEY is missing: health and bank data can be neither read nor stored')
}

// storage limitation: organizations that switched on automatic deletion (Verwaltung → Datenschutz), once a day
async function retention () {
  // the notification center keeps half a year (#273)
  const old = await db.asService(tx => tx`delete from public.notifications where created_at < now() - interval '180 days'`)
  if (old.count > 0) {
    app.log.info({ deleted: old.count }, 'old notifications removed')
  }
  // on unless switched off (#10)
  const orgs = await db.asService(tx => tx`
    select id from public.organizations where coalesce((settings -> 'privacy' ->> 'auto')::boolean, true)`)
  for (const { id } of orgs) {
    const [{ result }] = await db.asService(tx => tx`select public.apply_retention(${id}) as result`)
    // the files of what was deleted (documents, avatars, photos) go in the same run
    const files = await cleanupStorage({ db, storageUrl, serviceKey, org: id })
    app.log.info({ org: id, result, files }, 'retention')
    if (files.removed > 0) {
      await db.logEvent(id, null, 'cleanup', 'storage', `${files.removed} Dateien`, files)
    }
  }
}
// new self-registrations: a push to those who may approve them (every 2 minutes; the first run only records what waits)
const registrationCheck = () => notifyRegistrations({ db, push, authentik, mailers, publicUrl, log: app.log, pendingGroup: pendingGroupName }).catch(error => app.log.error({ err: error.message }, 'registration check failed'))
setTimeout(registrationCheck, 20_000)
setInterval(registrationCheck, 2 * 60 * 1000)

setTimeout(() => retention().catch(error => app.log.error({ err: error.message }, 'retention failed')), 60_000)
setInterval(() => retention().catch(error => app.log.error({ err: error.message }, 'retention failed')), 24 * 3600 * 1000)

// the fallback from .env is checked only when it really sends; an incomplete one runs in test mode (#110)
if (!mailer.dryRun) {
  mailer.verify().then(() => app.log.info('SMTP login ok'), error => app.log.error({ err: error.message }, 'SMTP login failed'))
} else if (env.MAIL_DRY_RUN !== 'true' && env.SMTP_HOST) {
  app.log.info('SMTP fallback from .env has no password: test mode; organizations enter their mail server in the app (Verwaltung → Organisation → Mail)')
}
