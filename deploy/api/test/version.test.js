import assert from 'node:assert/strict'
import { test } from 'node:test'
import { serverVersion } from '../src/version.js'

test('the server reports the version of the build, split into date and iteration', () => {
  assert.match(serverVersion.base, /^\d+\.\d+\.\d+$/)
  assert.match(serverVersion.build, /^\d*$/)
})
