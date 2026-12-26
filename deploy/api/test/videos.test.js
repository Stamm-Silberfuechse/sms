import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import test from 'node:test'
import Fastify from 'fastify'
import sharp from 'sharp'
import { HttpError } from '../src/errors.js'
import { createFrames, frameArgs, limiter, probeArgs, run } from '../src/frames.js'
import videos, { mediumOf, seconds } from '../src/routes/videos.js'

const ID = '11111111-2222-4333-8444-555555555555'
const picture = (width, height) => sharp({ create: { width, height, channels: 3, background: '#3a6' } }).jpeg().toBuffer()

test('ffmpeg reads from storage with the service key, seeks before reading and never enlarges', () => {
  const args = frameArgs({ url: 'http://storage:5000/object/gallery/o/g/v.mov', headers: { authorization: 'Bearer k', apikey: 'k' }, at: 3.5, size: 640 })
  assert.equal(args[args.indexOf('-headers') + 1], 'authorization: Bearer k\r\napikey: k\r\n')
  assert.ok(args.indexOf('-ss') < args.indexOf('-i'), 'input seeking (range requests, not decoding everything before)')
  assert.equal(args[args.indexOf('-ss') + 1], '3.5')
  assert.match(args[args.indexOf('-vf') + 1], /min\(640,iw\)/)
  assert.equal(args.at(-1), 'pipe:1')
  assert.equal(frameArgs({ url: 'u', headers: {}, at: -2, size: 160 })[frameArgs({ url: 'u', headers: {}, at: -2, size: 160 }).indexOf('-ss') + 1], '0')
  assert.ok(probeArgs({ url: 'u', headers: {} }).includes('format=duration'))
})

test('the limiter lets only n run at a time', async () => {
  const queue = limiter(2)
  let active = 0
  let most = 0
  await Promise.all(Array.from({ length: 6 }, () => queue(async () => {
    active++
    most = Math.max(most, active)
    await new Promise(r => setTimeout(r, 5))
    active--
  })))
  assert.equal(most, 2)
})

function fakeSpawn (code, out, err = '') {
  return () => {
    // eslint-disable-next-line unicorn/prefer-event-target -- stands in for a child process, which is an EventEmitter
    const child = new EventEmitter()
    // eslint-disable-next-line unicorn/prefer-event-target -- its streams too
    child.stdout = new EventEmitter()
    // eslint-disable-next-line unicorn/prefer-event-target -- its streams too
    child.stderr = new EventEmitter()
    child.kill = () => {}
    setImmediate(() => {
      if (out) {
        child.stdout.emit('data', Buffer.from(out))
      }
      if (err) {
        child.stderr.emit('data', Buffer.from(err))
      }
      child.emit('close', code)
    })
    return child
  }
}

test('run: the output, or the last line of the error', async () => {
  assert.equal(String(await run('x', [], { spawnImpl: fakeSpawn(0, 'ok') })), 'ok')
  await assert.rejects(run('ffmpeg', [], { spawnImpl: fakeSpawn(1, '', 'a\nInvalid data found\n') }), /ffmpeg 1: Invalid data found/)
})

test('a frame past the end falls back to the first; the poster has both sizes', async () => {
  const jpeg = await picture(1024, 576)
  const calls = []
  const exec = async (_cmd, args) => {
    const at = Number(args[args.indexOf('-ss') + 1])
    calls.push(at)
    return at > 10 ? Buffer.alloc(0) : jpeg
  }
  const frames = createFrames({ storageUrl: 'http://s', serviceKey: 'k', exec })
  const poster = await frames.poster('o/g/v.mp4', 99)
  assert.deepEqual(calls, [99, 0])
  assert.deepEqual([poster.width, poster.height], [1024, 576])
  const thumb = await sharp(poster.thumb).metadata()
  assert.deepEqual([thumb.width, thumb.height], [480, 270])
  await assert.rejects(createFrames({ storageUrl: 'http://s', serviceKey: 'k', exec: async () => Buffer.alloc(0) }).frame('v.mp4', 0, 160), /no frame/)
})

test('helpers', () => {
  assert.equal(mediumOf('o/g/abc.mov'), 'o/g/abc-md.jpg')
  assert.equal(seconds('2.5'), 2.5)
  assert.equal(seconds(''), null)
  assert.equal(seconds(-1), null)
  assert.equal(seconds('x'), null)
})

async function server ({ visible = true, editable = true } = {}) {
  const writes = []
  const stored = []
  const db = {
    asUser: async (_claims, fn) => fn((strings, ...values) => {
      const text = strings.join('?')
      if (text.includes('update public.gallery_photos')) {
        writes.push(values)
        return editable ? [{ id: ID }] : []
      }
      return visible ? [{ id: ID, organization_id: 'o', path: 'o/g/v.mov', thumbnail_path: 'o/g/v-thumb.jpg', duration: null, width: null, height: null }] : []
    }),
    asService: async fn => fn((_strings, ...values) => [{ id: ID, poster_at: 1.5, width: values[0], height: values[1], duration: values[2] }]),
  }
  const frames = {
    frame: async (_path, _at, size) => picture(size, size),
    poster: async () => ({ medium: Buffer.from('m'), thumb: Buffer.from('t'), width: 1080, height: 1920 }),
    duration: async () => 12.5,
  }
  const fetchImpl = async (url, init) => {
    stored.push({ url, upsert: init.headers['x-upsert'] })
    return { ok: true }
  }
  const app = Fastify()
  app.setErrorHandler((error, _req, reply) => reply.code(error instanceof HttpError ? error.status : 500).send({ error: error.message }))
  app.addHook('onRequest', async req => {
    req.claims = { sub: 'a' }
  })
  await app.register(videos, { db, storageUrl: 'http://storage:5000', serviceKey: 'k', frames, fetchImpl })
  return { app, writes, stored }
}

test('GET frame: a JPEG for whoever may see the video, 404 otherwise', async () => {
  const { app } = await server()
  const res = await app.inject(`/api/videos/${ID}/frame?at=2&size=160`)
  assert.equal(res.statusCode, 200)
  assert.equal(res.headers['content-type'], 'image/jpeg')
  assert.equal((await sharp(res.rawPayload).metadata()).width, 160)
  assert.equal((await (await server({ visible: false })).app.inject(`/api/videos/${ID}/frame`)).statusCode, 404)
  assert.equal((await app.inject('/api/videos/nope/frame')).statusCode, 404)
})

test('POST poster: checks the right to edit first, then writes both copies and fills in size and length', async () => {
  const { app, writes, stored } = await server()
  const res = await app.inject({ method: 'POST', url: `/api/videos/${ID}/poster`, payload: { at: 1.5 } })
  assert.equal(res.statusCode, 200)
  assert.deepEqual(writes, [[1.5, ID]])
  assert.deepEqual(stored.map(s => s.url), ['http://storage:5000/object/gallery/o/g/v-md.jpg', 'http://storage:5000/object/gallery/o/g/v-thumb.jpg'])
  assert.ok(stored.every(s => s.upsert === 'true'))
  assert.deepEqual(res.json(), { id: ID, poster_at: 1.5, width: 1080, height: 1920, duration: 12.5 })

  const denied = await server({ editable: false })
  assert.equal((await denied.app.inject({ method: 'POST', url: `/api/videos/${ID}/poster`, payload: { at: 1 } })).statusCode, 403)
  assert.equal(denied.stored.length, 0, 'nothing written without the right')
  assert.equal((await app.inject({ method: 'POST', url: `/api/videos/${ID}/poster`, payload: {} })).statusCode, 400)
})
