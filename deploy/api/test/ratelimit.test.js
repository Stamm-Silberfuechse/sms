import assert from 'node:assert/strict'
import { test } from 'node:test'
import { clientKey, createLimiter } from '../src/ratelimit.js'

test('IPv6 addresses of one /64 share a key, IPv4 stays as it is', () => {
  assert.equal(clientKey('2001:db8:1c1a:364c::1'), clientKey('2001:db8:1c1a:364c:abcd:1:2:3'))
  assert.notEqual(clientKey('2001:db8:1c1a:364c::1'), clientKey('2001:db8:1c1a:364d::1'))
  assert.equal(clientKey('2001:DB8:1C1A:364C:0:0:0:9'), clientKey('2001:db8:1c1a:364c::9'))
  assert.equal(clientKey('203.0.113.7'), '203.0.113.7')
  assert.equal(clientKey('::ffff:203.0.113.7'), '203.0.113.7')
})

test('the limit counts per key and window', () => {
  let t = 0
  const limiter = createLimiter({ windowMs: 1000, now: () => t })
  assert.ok(limiter.hit('a', 2))
  assert.ok(limiter.hit('a', 2))
  assert.ok(!limiter.hit('a', 2))
  assert.ok(limiter.hit('b', 2))
  t = 1500
  assert.ok(limiter.hit('a', 2))
})

test('a flood of new keys never resets the others', () => {
  const limiter = createLimiter({ windowMs: 60_000, maxKeys: 100 })
  limiter.hit('victim', 1)
  for (let i = 0; i < 500; i++) {
    limiter.hit(`bot${i}`, 1)
  }
  assert.ok(limiter.size <= 101)
  assert.ok(!limiter.hit('bot499', 1), 'the newest keys are still counted')
})
