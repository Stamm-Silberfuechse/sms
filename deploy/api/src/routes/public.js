// Published galleries, without login. Only photos and videos the database considers public
// (app.photo_is_public: gallery published, photo approved, nobody without photo consent
// recognizable), as short-lived signed links. The event's report comes along when it is marked public.
import { HttpError } from '../errors.js'
import { LEGAL_PAGES, legalValues, loadLegalTemplates, renderLegal } from '../legal.js'
import { richTextToHtml } from '../mail.js'
import { createSigner } from '../signer.js'

export default async function publicRoutes (app, { db, storageUrl, serviceKey, publicUrl, authUrl, docsUrl, legalTemplates = loadLegalTemplates() }) {
  const sign = createSigner({ storageUrl, serviceKey, publicUrl })

  // imprint and privacy notice filled with the organization's details (#96): the preview under Verwaltung → Datenschutz and what the
  // documentation publishes (#97). Public on purpose: these details belong on a public page anyway.
  app.get('/api/public/legal/:org/:page', async (req, reply) => {
    const { org, page } = req.params
    if (!LEGAL_PAGES.includes(page) || !legalTemplates) {
      throw new HttpError(404, 'Diese Seite gibt es nicht.')
    }
    const [row] = await db.asService(tx => tx`select settings from public.organizations where slug = ${org}`)
    if (!row) {
      throw new HttpError(404, 'Diese Organisation gibt es nicht.')
    }
    const html = renderLegal(legalTemplates[page], legalValues(row.settings, { appUrl: publicUrl, authUrl, docsUrl }))
    return reply
      .type('text/html; charset=utf-8')
      .header('cache-control', 'no-cache')
      // the pages bring their own styles and nothing else
      .header('content-security-policy', 'default-src \'none\'; style-src \'unsafe-inline\'; img-src data:; base-uri \'none\'; form-action \'none\'')
      .send(html)
  })

  // for pages without a login or organization (the page "your login isn't linked to a member yet", the login page, #89): whom to ask and
  // the addresses of the privacy notice and imprint, when the installation has exactly one organization
  app.get('/api/public/info', async () => {
    const orgs = await db.asService(tx => tx`
      select name, nullif(settings -> 'privacy' ->> 'contact', '') as contact,
             nullif(settings -> 'privacy' ->> 'policy_url', '') as privacy_url, nullif(settings -> 'privacy' ->> 'imprint_url', '') as imprint_url
      from public.organizations limit 2`)
    if (orgs.length !== 1) {
      return { organization: null, contact: null, privacy_url: null, imprint_url: null }
    }
    const [o] = orgs
    return { organization: o.name, contact: o.contact, privacy_url: o.privacy_url, imprint_url: o.imprint_url }
  })

  app.get('/api/public/galleries/:slug', async (req, reply) => {
    const { gallery, photos } = await db.asService(async tx => {
      const [gallery] = await tx`
        select g.id, g.title, g.description, g.published_at, e.starts_at, e.ends_at, e.all_day,
               case when e.report_public and e.report_html <> '' then e.report_html end as report_html,
               coalesce(nullif(e.report_author_name, ''), (select p.first_name || ' ' || left(p.last_name, 1) || '.'
                 from public.persons p where p.id = e.report_author_person_id)) as report_author,
               o.name as organization, o.settings -> 'branding' as branding,
               nullif(o.settings -> 'privacy' ->> 'policy_url', '') as privacy_url, nullif(o.settings -> 'privacy' ->> 'imprint_url', '') as imprint_url
        from public.galleries g
        join public.organizations o on o.id = g.organization_id
        left join public.events e on e.id = g.event_id
        where g.public_slug = ${req.params.slug} and g.published`
      if (!gallery) {
        return {}
      }
      const photos = await tx`
        select p.id, p.kind, p.duration, p.path, p.thumbnail_path, app.gallery_medium(p.path) as poster_path, p.width, p.height, p.caption, p.taken_at,
               coalesce(nullif(p.photographer_name, ''), (select pe.first_name || ' ' || left(pe.last_name, 1) || '.'
                 from public.persons pe where pe.id = p.photographer_person_id)) as photographer
        from public.gallery_photos p where p.gallery_id = ${gallery.id} and app.photo_is_public(p)
        order by p.taken_at nulls last, p.created_at`
      return { gallery, photos }
    })
    if (!gallery) {
      throw new HttpError(404, 'Diese Galerie gibt es nicht oder sie ist nicht öffentlich.')
    }
    // a video: the file itself (played with range requests) and its 1024 px poster frame
    const urls = await sign(photos.flatMap(p => p.kind === 'video' ? [p.path, p.thumbnail_path, p.poster_path] : [p.path, p.thumbnail_path]))
    // short: a withdrawn photo consent must take effect quickly
    reply.header('cache-control', 'private, max-age=60')
    return {
      // the internal id stays inside
      gallery: Object.fromEntries(Object.entries(gallery).filter(([key]) => !['id', 'report_html', 'report_author'].includes(key))),
      // the report only when its writer marked it public; cleaned like newsletters
      report: gallery.report_html ? { html: richTextToHtml(gallery.report_html), author: gallery.report_author } : null,
      photos: photos.map(p => ({
        id: p.id, width: p.width, height: p.height, caption: p.caption, taken_at: p.taken_at, photographer: p.photographer,
        url: urls[p.path], thumbnail_url: urls[p.thumbnail_path],
        ...(p.kind === 'video' ? { kind: 'video', duration: p.duration, poster_url: urls[p.poster_path] ?? null } : { kind: 'photo' }),
      })),
    }
  })
}
