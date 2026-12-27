import assert from 'node:assert/strict'
import { test } from 'node:test'
import { HttpError, requirePermission } from '../src/errors.js'

// #11: a request without (or with a malformed) organization is a bad request, never a database error (500)
test('requirePermission refuses a missing or malformed organization before asking the database', async () => {
  let asked = 0
  const db = {
    asUser: async () => {
      asked++
      return true
    },
  }
  for (const org of [undefined, null, '', 'abc', 42, '11111111-1111-4111-8111-11111111111']) {
    await assert.rejects(requirePermission(db, {}, org, 'org.admin'), e => e instanceof HttpError && e.status === 400)
  }
  assert.equal(asked, 0)
  await requirePermission(db, {}, '11111111-1111-4111-8111-111111111111', 'org.admin')
  assert.equal(asked, 1)
})
