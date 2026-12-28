import assert from 'node:assert/strict'
import { test } from 'node:test'
import Fastify from 'fastify'
import geo, { toPlace } from '../src/routes/geo.js'
import { BUILTIN_TEMPLATE, fillPlaceholders, renderTemplate, templateValues } from '../src/templates.js'

test('placeholders: the content is HTML, everything else is escaped, unknown ones stay', () => {
  const out = fillPlaceholders('<mj-text>{{ inhalt }}|{{organisation}}|{{Betreff}}|{{tippfehler}}</mj-text>',
    templateValues({ bodyHtml: '<p>Hallo</p>', organization: 'Stamm & Co', subject: '<b>x</b>' }))
  assert.equal(out, '<mj-text><p>Hallo</p>|Stamm &amp; Co|&lt;b&gt;x&lt;/b&gt;|{{tippfehler}}</mj-text>')
})

test('the built-in template renders to a complete mail in the organization\'s color', async () => {
  const { html, errors } = await renderTemplate(BUILTIN_TEMPLATE,
    templateValues({ subject: 'Lager', bodyHtml: '<p>Packliste</p>', organization: 'Stamm Test', color: '#123456' }))
  assert.deepEqual(errors, [])
  assert.match(html, /<!doctype html>/i)
  assert.match(html, /<title>Lager<\/title>/)
  assert.match(html, /Packliste/)
  assert.match(html, /#123456/)
})

test('template errors are listed with their line instead of thrown', async () => {
  const { errors } = await renderTemplate('<mjml>\n<mj-body>\n<mj-sektion></mj-sektion>\n</mj-body>\n</mjml>', templateValues({}))
  assert.equal(errors.length, 1)
  assert.equal(errors[0].line, 3)
})

test('places from OpenStreetMap: named places keep their name, addresses read naturally', () => {
  const hut = toPlace({ properties: { name: 'Pfadfinderheim', street: 'Waldweg', housenumber: '3', postcode: '90402', city: 'Nürnberg', type: 'house', countrycode: 'DE' }, geometry: { coordinates: [11.1, 49.4] } })
  assert.equal(hut.label, 'Pfadfinderheim, Waldweg 3, 90402 Nürnberg')
  assert.deepEqual([hut.street, hut.zip, hut.city, hut.lat, hut.lon], ['Waldweg 3', '90402', 'Nürnberg', 49.4, 11.1])
  const house = toPlace({ properties: { street: 'Hauptmarkt', housenumber: '18', postcode: '90403', city: 'Nürnberg', type: 'house', countrycode: 'DE' }, geometry: { coordinates: [11, 49] } })
  assert.equal(house.label, 'Hauptmarkt 18, 90403 Nürnberg')
  const town = toPlace({ properties: { name: 'Weiden in der Oberpfalz', type: 'city', state: 'Bayern', countrycode: 'DE' }, geometry: { coordinates: [12, 49.6] } })
  assert.equal(town.label, 'Weiden in der Oberpfalz')
  const abroad = toPlace({ properties: { name: 'Kandersteg', type: 'city', postcode: '3718', country: 'Schweiz', countrycode: 'CH' }, geometry: { coordinates: [7.6, 46.4] } })
  assert.equal(abroad.label, '3718 Kandersteg, Schweiz')
})

test('address search: short queries are skipped, answers are cached', async () => {
  let calls = 0
  const app = Fastify()
  app.addHook('onRequest', async req => {
    req.claims = { sub: 'u1' }
  })
  await app.register(geo, {
    userAgent: 'test',
    fetchImpl: async url => {
      calls++
      assert.equal(url.searchParams.get('lat'), '49.4500')
      return Response.json({ features: [{ properties: { street: 'Hauptmarkt', housenumber: '18', city: 'Nürnberg', type: 'house' }, geometry: { coordinates: [11, 49] } }] })
    },
  })
  assert.deepEqual((await app.inject('/api/geo/search?q=ab')).json(), [])
  const first = await app.inject('/api/geo/search?q=Hauptmarkt%2018&lat=49.45&lon=11.08')
  const second = await app.inject('/api/geo/search?q=hauptmarkt 18&lat=49.45&lon=11.08')
  assert.equal(first.json()[0].label, 'Hauptmarkt 18, Nürnberg')
  assert.deepEqual(second.json(), first.json())
  assert.equal(calls, 1)
})

test('the built-in template has a dark mode with the dark main color (#114)', async () => {
  const { html, errors } = await renderTemplate(BUILTIN_TEMPLATE, templateValues({ subject: 'x', bodyHtml: '<p>Hallo</p>', organization: 'Stamm', color: '#8d1d23', colorDark: '#cc666b' }))
  assert.deepEqual(errors, [])
  assert.match(html, /<meta name="color-scheme" content="light dark">/)
  assert.match(html, /@media \(prefers-color-scheme: dark\)/)
  assert.match(html, /\.sms-card a \{ color: #cc666b !important; \}/)
  assert.match(html, /class="sms-card"/)
  // only the card and the page turn dark, not every table (the head keeps the main color)
  assert.doesNotMatch(html, /\.sms-(page|card) table/)
})

test('without a dark main color the main color is used, and {{farbe_dunkel}} is a placeholder', () => {
  assert.equal(templateValues({ color: '#8d1d23' }).farbe_dunkel, '#8d1d23')
  assert.equal(fillPlaceholders('{{farbe_dunkel}}', templateValues({ color: '#111111', colorDark: '#eeeeee' })), '#eeeeee')
})
