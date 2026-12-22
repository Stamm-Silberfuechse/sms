import assert from 'node:assert/strict'
import { test } from 'node:test'
import { authentikData, openExport } from '../src/routes/sensitive.js'
import { context, createVault } from '../src/vault.js'

const ORG = '11111111-1111-4111-8111-111111111111'
const SUB = '22222222-2222-4222-8222-222222222222'

function doc (vault, image) {
  return {
    person: { organization_id: ORG, first_name: 'Kind', last_name: 'A' },
    details: [],
    registrations: [],
    signatures: [{ event: 'Lager', submission_id: SUB, signed_name: 'Mutter A', image: image ?? vault.seal('iVBORw0K', context(ORG, 'signature', SUB)) }],
  }
}

test('signatures in the data export come as PNG data URLs, without the internal submission id', () => {
  const vault = createVault({ key: 'key-one' })
  const [g] = openExport(vault, doc(vault)).signatures
  assert.equal(g.image, 'data:image/png;base64,iVBORw0K')
  assert.equal(g.signed_name, 'Mutter A')
  assert.equal('submission_id' in g, false)
})

test('a signature that cannot be opened is null, the export still works', () => {
  const vault = createVault({ key: 'key-one' })
  const sealed = createVault({ key: 'key-two' }).seal('x', context(ORG, 'signature', SUB))
  assert.equal(openExport(vault, doc(vault, sealed)).signatures[0].image, null)
})

test('Authentik data: the fields of the login, group names sorted; nothing without a login or Authentik', async () => {
  const authentik = {
    configured: true,
    userByUuid: async () => ({
      username: 'm@example.invalid', name: 'Mutter', email: 'm@example.invalid', is_active: true, date_joined: '2026-01-01',
      last_login: null, password: 'never', groups_obj: [{ name: 'SMS Beta Nutzer' }, { name: 'Fermate Admins' }],
    }),
  }
  assert.deepEqual(await authentikData(authentik, 'u'), {
    username: 'm@example.invalid', name: 'Mutter', email: 'm@example.invalid', active: true, joined: '2026-01-01', last_login: null,
    groups: ['Fermate Admins', 'SMS Beta Nutzer'],
  })
  assert.equal(await authentikData(authentik, null), null)
  assert.equal(await authentikData({ configured: false }, 'u'), null)
  const down = async () => {
    throw new Error('down')
  }
  assert.equal(await authentikData({ configured: true, userByUuid: down }, 'u'), null)
})

test('reading registrations is logged when anything encrypted is in them, answers included (#14)', async () => {
  const { hasSensitive } = await import('../src/routes/sensitive.js')
  assert.equal(hasSensitive({ diet: '', allergies: '', answers: {} }), false)
  assert.equal(hasSensitive({ diet: '', allergies: '', answers: null }), false)
  assert.equal(hasSensitive({ diet: '', allergies: '', answers: { t: 'enc:v1:x' } }), true)
  assert.equal(hasSensitive({ diet: 'enc:v1:x', allergies: '', answers: {} }), true)
})
