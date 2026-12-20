import assert from 'node:assert/strict'
import { test } from 'node:test'
import { attachmentPath } from '../src/attachments.js'

const ORG = '11111111-1111-4111-8111-111111111111'
const OTHER = '22222222-2222-4222-8222-222222222222'

test('a path inside the own organization is kept and encoded', () => {
  assert.equal(attachmentPath(ORG, `${ORG}/m1/ab12-Liste Zelte.pdf`), `${ORG}/m1/ab12-Liste%20Zelte.pdf`)
})

test('paths with .. or . parts are refused', () => {
  for (const p of [`${ORG}/../avatars/x.png`, `${ORG}/m1/../../${OTHER}/m2/x.pdf`, `${ORG}/./x.pdf`, `${ORG}/m1/..`]) {
    assert.throws(() => attachmentPath(ORG, p), { status: 422 }, p)
  }
})

test('other organizations, absolute paths, empty parts and non-strings are refused', () => {
  for (const p of [`${OTHER}/m1/x.pdf`, `/${ORG}/m1/x.pdf`, `${ORG}//x.pdf`, `${ORG}/`, ORG, '', null, undefined, 42, { a: 1 }]) {
    assert.throws(() => attachmentPath(ORG, p), { status: 422 }, String(p))
  }
})
