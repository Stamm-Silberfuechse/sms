import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createMfa, hasMfa, MfaRequired } from '../src/mfa.js'

test('a second factor is "mfa" in the amr claim', () => {
  assert.equal(hasMfa({ amr: ['pwd', 'mfa'] }), true)
  assert.equal(hasMfa({ amr: ['pwd'] }), false)
  assert.equal(hasMfa({}), false)
  assert.equal(hasMfa(null), false)
})

test('required: without a second factor need() throws 403 with the code mfa_required', () => {
  const mfa = createMfa({ required: true })
  assert.equal(mfa.ok({ amr: ['pwd'] }), false)
  assert.doesNotThrow(() => mfa.need({ amr: ['pwd', 'mfa'] }))
  assert.throws(() => mfa.need({ amr: ['pwd'] }), error => error instanceof MfaRequired && error.status === 403 && error.reason === 'mfa_required')
})

test('switched off (REQUIRE_MFA=false), everything passes', () => {
  const mfa = createMfa({ required: false })
  assert.equal(mfa.ok({ amr: ['pwd'] }), true)
  assert.doesNotThrow(() => mfa.need({}))
})
