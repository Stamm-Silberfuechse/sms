import assert from 'node:assert/strict'
import { test } from 'node:test'
import Fastify from 'fastify'
import { LEGAL_FIELDS, legalValues, loadLegalTemplates, placeholdersLeft, renderLegal } from '../src/legal.js'
import publicRoutes from '../src/routes/public.js'

// #96: the templates carry no data of a particular group, sms-api fills them with the organization's details
const templates = loadLegalTemplates()
const FULL = Object.fromEntries(LEGAL_FIELDS.map(key => [key, `Wert ${key}`]))
FULL.board = 'Erika Mustermann (Vorsitzende)\n\nMax Muster'
const URLS = { appUrl: 'https://sms.example.invalid', authUrl: 'https://auth.example.invalid/application/o/sms/', docsUrl: 'https://docs.example.invalid/' }

test('the templates are found and contain no group\'s details', () => {
  assert.ok(templates, 'docs/impressum.html and docs/datenschutz.html')
  for (const html of Object.values(templates)) {
    assert.doesNotMatch(html, /Silberfüchse|Heyder|Häublein|Seubert|auth\.stamm-silberfuechse/)
    assert.ok(placeholdersLeft(html) > 5)
  }
})

test('every detail filled: no placeholder is left on either page', () => {
  const values = legalValues({ legal: FULL, privacy: { contact: 'Datenschutz, datenschutz@example.invalid' } }, URLS)
  for (const [page, html] of Object.entries(templates)) {
    const out = renderLegal(html, values)
    assert.equal(placeholdersLeft(out), 0, `${page}: ${out.match(/class="ph"[^<]*/g)}`)
    assert.match(out, /Wert holder/)
  }
  const imprint = renderLegal(templates['impressum.html'], values)
  assert.match(imprint, /<li>Erika Mustermann \(Vorsitzende\)<\/li>\s*<li>Max Muster<\/li>/)
  assert.match(imprint, /docs\.example\.invalid/)
  assert.match(renderLegal(templates['datenschutz.html'], values), /auth\.example\.invalid/)
})

test('an empty detail stays a visible placeholder, an empty optional line vanishes', () => {
  const values = legalValues({ legal: { ...FULL, street: '', federation: '' } }, URLS)
  const out = renderLegal(templates['impressum.html'], values)
  assert.match(out, /data-legal="street">\[Straße und Hausnummer\]/)
  assert.doesNotMatch(out, /data-legal="federation"/)
  // § 18 MStV falls back to the representative
  const noResponsible = renderLegal(templates['impressum.html'], legalValues({ legal: { ...FULL, responsible: '' } }, URLS))
  assert.doesNotMatch(noResponsible, /data-legal="responsible"/)
})

test('values are text, never markup', () => {
  const out = renderLegal('<p><span class="ph" data-legal="holder">[x]</span></p><ul data-legal-list="board"><li class="ph">[y]</li></ul>',
    { holder: '<script>alert(1)</script>', board: '<img src=x onerror=alert(1)>' })
  assert.equal(out, '<p>&lt;script&gt;alert(1)&lt;/script&gt;</p><ul>\n      <li>&lt;img src=x onerror=alert(1)&gt;</li>\n    </ul>')
  // objects or numbers in the settings do not break the page
  assert.equal(renderLegal('<span class="ph" data-legal="holder">[x]</span>', { holder: { a: 1 } }), '<span class="ph" data-legal="holder">[x]</span>')
})

test('GET /api/public/legal/<org>/<page> serves the filled page, other pages and organizations are 404', async () => {
  const db = { asService: async fn => fn((strings, slug) => slug === 'stamm' ? [{ settings: { legal: { holder: 'Stamm Muster' } } }] : []) }
  const app = Fastify()
  await app.register(publicRoutes, { db, storageUrl: 'http://s', serviceKey: 'k', publicUrl: 'https://sms.example.invalid', ...URLS, legalTemplates: templates })
  const ok = await app.inject('/api/public/legal/stamm/impressum.html')
  assert.equal(ok.statusCode, 200)
  assert.match(ok.headers['content-type'], /text\/html/)
  assert.match(ok.headers['content-security-policy'], /default-src 'none'/)
  assert.match(ok.body, /Stamm Muster/)
  assert.equal((await app.inject('/api/public/legal/stamm/geheim.html')).statusCode, 404)
  assert.equal((await app.inject('/api/public/legal/andere/impressum.html')).statusCode, 404)
  await app.close()
})
