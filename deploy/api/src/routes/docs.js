// Publishing the documentation from the app (#97), Verwaltung → Datenschutz → „Dokumentation veröffentlichen“.
//   GET  /api/docs/status?org=     whether this installation can publish, where to, and the current publication (org.admin)
//   POST /api/docs/publish {org}   the handbook of this version with the organization's imprint and privacy notice (org.admin;
//                                  with several organizations only the platform administration: the site is the installation's)
// Only when the installation is set up for it: DOCS_PUBLISH_URL (the public address) and the folder DOCS_PUBLISH_DIR mounted at
// /var/lib/sms-docs (deploy/compose.yaml). Afterwards empty addresses of the privacy notice and imprint point at the published pages.
import fs from 'node:fs'
import { currentBuild, publishDocs } from '../docs-publish.js'
import { HttpError, requirePermission, requirePlatformAdmin } from '../errors.js'
import { LEGAL_PAGES, legalValues, loadLegalTemplates, placeholdersLeft, renderLegal } from '../legal.js'
import { serverVersion } from '../version.js'

export default async function docsRoutes (app, {
  db, publicUrl, authUrl, docsUrl, outDir = '/var/lib/sms-docs', siteDir = new URL('../../docs-site/', import.meta.url).pathname,
  legalTemplates = loadLegalTemplates(),
}) {
  const url = docsUrl ? docsUrl.replace(/\/$/, '') : ''
  const handbook = fs.existsSync(`${siteDir}/index.html`)
  const enabled = Boolean(url && handbook && legalTemplates)
  // why the card cannot publish, in words
  let reason = ''
  if (!url) {
    reason = 'Diese Installation ist nicht zum Veröffentlichen eingerichtet (DOCS_PUBLISH_URL und DOCS_PUBLISH_DIR in der .env des Servers).'
  } else if (!handbook) {
    reason = 'Das Image dieser Version enthält kein Handbuch.'
  } else if (!legalTemplates) {
    reason = 'Die Vorlagen für Impressum und Datenschutz fehlen.'
  }

  const organization = async org => {
    const [row] = await db.asService(tx => tx`
      select o.settings, (select count(*)::int from public.organizations) as organizations from public.organizations o where o.id = ${org}`)
    return row
  }

  app.get('/api/docs/status', async req => {
    const org = req.query.org
    await requirePermission(db, req.claims, org, 'org.admin')
    return { enabled, reason, url, current: enabled ? await currentBuild(outDir) : null, version: serverVersion }
  })

  app.post('/api/docs/publish', async req => {
    const org = req.body?.org
    await requirePermission(db, req.claims, org, 'org.admin')
    if (!enabled) {
      throw new HttpError(409, reason)
    }
    const row = await organization(org)
    if (row.organizations > 1) {
      await requirePlatformAdmin(db, req.claims)
    }
    const values = legalValues(row.settings, { appUrl: publicUrl, authUrl, docsUrl: url })
    const pages = Object.fromEntries(LEGAL_PAGES.map(page => [page, renderLegal(legalTemplates[page], values)]))
    const missing = Object.values(pages).reduce((n, html) => n + placeholdersLeft(html), 0)
    const version = serverVersion.build ? `${serverVersion.base}+${serverVersion.build}` : serverVersion.base
    const build = await publishDocs({ siteDir, outDir, pages, info: { version } })
    // the app links the published pages where no other address was entered
    await db.asService(tx => tx`
      update public.organizations set settings = jsonb_set(coalesce(settings, '{}'), '{privacy}', coalesce(settings -> 'privacy', '{}') || jsonb_strip_nulls(jsonb_build_object(
        'policy_url', case when coalesce(settings -> 'privacy' ->> 'policy_url', '') = '' then ${`${url}/datenschutz.html`}::text end,
        'imprint_url', case when coalesce(settings -> 'privacy' ->> 'imprint_url', '') = '' then ${`${url}/impressum.html`}::text end)))
      where id = ${org}`)
    await db.logEvent(org, req.claims.sub, 'docs.publish', 'organizations', `Dokumentation ${version}`, { url, build, placeholders: missing })
    req.log.info({ build, version }, 'documentation published')
    return { url, build, version, placeholders: missing, current: await currentBuild(outDir) }
  })
}
