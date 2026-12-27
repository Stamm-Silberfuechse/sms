import assert from 'node:assert/strict'
import { test } from 'node:test'
import Fastify from 'fastify'
import { loggerOptions, serializeRequest, shortenIp } from '../src/logging.js'

// #88: the log keeps the network, never the full client address
test('shortenIp drops the host part of IPv4 and IPv6 addresses', () => {
  assert.equal(shortenIp('203.0.113.77'), '203.0.113.0')
  assert.equal(shortenIp('::ffff:198.51.100.9'), '198.51.100.0')
  assert.equal(shortenIp('2001:db8:abcd:12:1:2:3:4'), '2001:db8:abcd::')
  assert.equal(shortenIp('2001:0db8:0001::5'), '2001:db8:1::')
  assert.equal(shortenIp('2001:db8::1'), '2001:db8:0::')
  assert.equal(shortenIp('::1'), '0:0:0::')
  assert.equal(shortenIp(''), '')
  assert.equal(shortenIp(undefined), '')
  assert.equal(shortenIp('not an address'), '')
})

test('a logged request has method, path without query and the shortened address only', () => {
  const out = serializeRequest({ method: 'GET', url: '/api/x?search=Erika%20Muster&token=abc', ip: '203.0.113.77', headers: { cookie: 'a' }, socket: { remotePort: 5 } })
  assert.deepEqual(out, { method: 'GET', url: '/api/x', client: '203.0.113.0' })
})

test('Fastify writes no full address, port or query into its log', async () => {
  const lines = []
  const stream = { write: line => lines.push(line) }
  const app = Fastify({ logger: { ...loggerOptions('info'), stream }, trustProxy: true })
  app.get('/api/ping', async () => ({ ok: true }))
  await app.inject({ method: 'GET', url: '/api/ping?name=Erika', headers: { 'x-forwarded-for': '203.0.113.77' } })
  await app.close()
  const log = lines.join('')
  assert.match(log, /"client":"203\.0\.113\.0"/)
  assert.doesNotMatch(log, /203\.0\.113\.77|remotePort|Erika/)
})
