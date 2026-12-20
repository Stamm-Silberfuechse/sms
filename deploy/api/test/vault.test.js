import assert from 'node:assert/strict'
import { test } from 'node:test'
import Fastify from 'fastify'
import { bankProblem, ibanValid } from '../src/routes/finance.js'
import geo from '../src/routes/geo.js'
import { openExport, openRegistration, sealRegistration } from '../src/routes/sensitive.js'
import { context, createVault, isSealed, openObject, sealObject, sealRows } from '../src/vault.js'

const ORG = '11111111-1111-4111-8111-111111111111'
const OTHER = '22222222-2222-4222-8222-222222222222'

test('values are encrypted, typed, and only readable with the key and in their own place', () => {
  const v = createVault({ key: 'key-one' })
  const ctx = context(ORG, 'health', 'allergies')
  const stored = v.seal('Nüsse', ctx)
  assert.match(stored, /^enc:v1:[0-9a-f]{8}:[A-Za-z0-9+/=]+$/)
  assert.ok(!stored.includes('Nüsse'))
  assert.ok(isSealed(stored))
  assert.notEqual(v.seal('Nüsse', ctx), stored, 'a new nonce every time')
  assert.equal(v.open(stored, ctx), 'Nüsse')
  assert.equal(v.open(v.seal(true, ctx), ctx), true, 'types survive')
  assert.throws(() => v.open(stored, context(ORG, 'health', 'diet')), /cannot be decrypted/, 'not in another field')
  assert.throws(() => v.open(stored, context(OTHER, 'health', 'allergies')), /cannot be decrypted/, 'nor in another organization')
  assert.throws(() => createVault({ key: 'key-two' }).open(stored, ctx), /unknown key/, 'nor with another key')
  assert.throws(() => v.open(`${stored.slice(0, -6)}AAAAAA`, ctx), /cannot be decrypted/, 'tampering is detected')
  assert.throws(() => v.open('Nüsse', ctx), /not encrypted/)
  assert.throws(() => createVault({}).seal('x', ctx), /DATA_KEY is missing/)
})

test('rotation: the old key stays readable, values move to the new one', () => {
  const old = createVault({ key: 'old' })
  const stored = old.seal('DE89370400440532013000', context(ORG, 'bank', 'iban'))
  const both = createVault({ key: 'new', oldKeys: 'old' })
  assert.equal(both.open(stored, context(ORG, 'bank', 'iban')), 'DE89370400440532013000')
  assert.ok(both.isStale(stored))
  const rows = sealRows(both, {
    person_details: [{ organization_id: ORG, section: 'bank', person_id: 'p', data: { iban: stored, bic: 'COBADEFFXXX', note: '' } }],
    event_registrations: [{ id: 'r', organization_id: ORG, diet: 'vegan', allergies: '', answers: { size: 'M' } }],
    sepa_runs: [{ id: 's', organization_id: ORG, xml: '<Document/>' }],
    registration_signatures: [{ submission_id: 'g', organization_id: ORG, image: old.seal('UE5H', context(ORG, 'signature', 'g')) }],
  })
  const fresh = createVault({ key: 'new' })
  const data = rows.person_details[0].data
  assert.deepEqual(Object.keys(data), ['iban', 'bic'], 'blank values are dropped')
  assert.ok(!fresh.isStale(data.iban))
  assert.deepEqual(openObject(fresh, data, { org: ORG, section: 'bank' }).values, { iban: 'DE89370400440532013000', bic: 'COBADEFFXXX' })
  assert.deepEqual(openRegistration(fresh, rows.event_registrations[0]), { diet: 'vegan', allergies: '', answers: { size: 'M' } })
  assert.equal(fresh.open(rows.sepa_runs[0].xml, context(ORG, 'sepa', 's')), '<Document/>')
  assert.equal(fresh.open(rows.registration_signatures[0].image, context(ORG, 'signature', 'g')), 'UE5H', 'signatures move to the new key')
  const file = old.sealBytes(Buffer.from('%PDF-1.4'), context(ORG, 'documents', 'f'))
  assert.ok(both.isStaleBytes(file) && !fresh.isStaleBytes(fresh.sealBytes(Buffer.from('x'), 'c')))
  assert.equal(fresh.openBytes(both.sealBytes(both.openBytes(file, context(ORG, 'documents', 'f')), context(ORG, 'documents', 'f')), context(ORG, 'documents', 'f')).toString(), '%PDF-1.4', 'documents move to the new key')
  const again = sealRows(fresh, rows)
  assert.equal(again.person_details[0].data.iban, data.iban, 'current values stay as they are')
})

test('saving keeps the ciphertext of unchanged values, so the history shows only real changes', () => {
  const v = createVault({ key: 'k' })
  const first = sealObject(v, { allergies: 'Nüsse', diet: 'vegan', swimmer: false, note: '' }, { org: ORG, section: 'health' })
  assert.deepEqual(Object.keys(first), ['allergies', 'diet', 'swimmer'])
  const second = sealObject(v, { allergies: 'Nüsse', diet: 'vegetarisch', swimmer: false }, { org: ORG, section: 'health', previous: first })
  assert.equal(second.allergies, first.allergies)
  assert.equal(second.swimmer, first.swimmer)
  assert.notEqual(second.diet, first.diet)
  const { values, unreadable } = openObject(v, { ...second, broken: 'enc:v1:00000000:AAAA' }, { org: ORG, section: 'health' })
  assert.deepEqual(values, { allergies: 'Nüsse', diet: 'vegetarisch', swimmer: false })
  assert.deepEqual(unreadable, ['broken'])
})

test('registrations: the health part goes in the same place as a member\'s, so taking over keeps it readable', () => {
  const v = createVault({ key: 'k' })
  const sealed = sealRegistration(v, ORG, { diet: 'vegan', allergies: 'Nüsse', answers: { size: 'M', note: '' } })
  assert.ok(isSealed(sealed.diet) && isSealed(sealed.allergies) && Object.values(sealed.answers).every(x => isSealed(x)))
  // registration_to_member() copies diet and allergies into the member's health data as they are
  assert.deepEqual(openObject(v, { diet: sealed.diet, allergies: sealed.allergies }, { org: ORG, section: 'health' }).values,
    { diet: 'vegan', allergies: 'Nüsse' })
  assert.deepEqual(sealRegistration(v, ORG, { diet: '', allergies: '', answers: {} }), { diet: '', allergies: '', answers: {} })
  const doc = openExport(v, {
    person: { organization_id: ORG, first_name: 'Ida' },
    details: [{ section: 'health', data: { allergies: sealed.allergies } }],
    registrations: [{ event: 'Lager', ...sealed }],
  })
  assert.deepEqual(doc.details, { health: { allergies: 'Nüsse' } })
  assert.equal(doc.registrations[0].diet, 'vegan')
})

test('bank status: only what is missing, the same rules as the app', () => {
  assert.ok(ibanValid('DE89 3704 0044 0532 0130 00'))
  assert.ok(!ibanValid('DE00370400440532013000'))
  const ok = { iban: 'DE89370400440532013000', mandate_ref: 'M1', mandate_date: '2024-01-01', account_holder: 'Eva' }
  assert.equal(bankProblem(ok), '')
  assert.equal(bankProblem({}), 'keine IBAN')
  assert.equal(bankProblem({ ...ok, iban: 'DE00370400440532013000' }), 'IBAN ungültig')
  assert.equal(bankProblem({ ...ok, mandate_date: '' }), 'kein Mandatsdatum')
})

test('map tiles come through the server, cached, without the visitor\'s address', async () => {
  const calls = []
  const app = Fastify()
  await app.register(geo, {
    userAgent: 'test',
    fetchImpl: async (url, init) => {
      calls.push({ url: String(url), headers: init.headers })
      return new Response(new Uint8Array([137, 80, 78, 71]), { status: 200 })
    },
  })
  const res = await app.inject({ url: '/api/public/tiles/3/4/5.png', headers: { 'x-forwarded-for': '203.0.113.9' } })
  assert.equal(res.statusCode, 200)
  assert.equal(res.headers['content-type'], 'image/png')
  await app.inject({ url: '/api/public/tiles/3/4/5.png' })
  assert.equal(calls.length, 1, 'the second time from the cache')
  assert.equal(calls[0].url, 'https://tile.openstreetmap.org/3/4/5.png')
  assert.deepEqual(Object.keys(calls[0].headers), ['user-agent'], 'nothing about the visitor is passed on')
  assert.equal((await app.inject({ url: '/api/public/tiles/3/8/5.png' })).statusCode, 404, 'only tiles that exist')
  assert.equal((await app.inject({ url: '/api/public/tiles/3/4/x.png' })).statusCode, 404)
})

test('files are encrypted as a whole, tied to their place, and readable with the old key until re-encrypted', () => {
  const v = createVault({ key: 'key-one' })
  const bytes = Buffer.from('%PDF-1.4 ein Führungszeugnis', 'utf8')
  const ctx = `${ORG}|documents|file-1`
  const stored = v.sealBytes(bytes, ctx)
  assert.ok(!stored.includes(bytes), 'the clear text is not in it')
  assert.deepEqual(v.openBytes(stored, ctx), bytes)
  assert.notDeepEqual(v.sealBytes(bytes, ctx), stored, 'a new nonce every time')
  assert.throws(() => v.openBytes(stored, `${ORG}|documents|file-2`), /cannot be decrypted/, 'not as another file')
  assert.throws(() => v.openBytes(stored, `${OTHER}|documents|file-1`), /cannot be decrypted/, 'nor in another organization')
  assert.throws(() => createVault({ key: 'key-two' }).openBytes(stored, ctx), /unknown key/, 'nor with another key')
  assert.deepEqual(createVault({ key: 'key-two', oldKeys: 'key-one' }).openBytes(stored, ctx), bytes, 'the old key still opens it')
  const tampered = Buffer.from(stored)
  tampered[tampered.length - 1] ^= 1
  assert.throws(() => v.openBytes(tampered, ctx), /cannot be decrypted/, 'tampering is detected')
  assert.throws(() => v.openBytes(bytes, ctx), /not encrypted/)
})
